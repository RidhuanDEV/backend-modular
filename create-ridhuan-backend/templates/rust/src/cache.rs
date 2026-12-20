//! Caches access facts until they change. Every entry stores the markers that
//! were current before its database read, and `clear` replaces a marker. A slow
//! request therefore cannot write old access back after an administrator's
//! change. The lifetime only matters when `clear` cannot reach Redis.
use super::*;
use redis::AsyncCommands;
use runtime::SharedRedis;
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use std::{
    sync::Mutex,
    time::{Duration, Instant},
};

const READ_LIMIT: Duration = Duration::from_millis(200);
const CLEAR_LIMIT: Duration = Duration::from_secs(1);
const CLEAR_ATTEMPTS: u8 = 3;
const PAUSE: Duration = Duration::from_secs(1);
/// Markers outlive every entry written under an older marker.
const MARKER_GRACE: u64 = 300;

#[derive(Serialize)]
struct Written<'a, T> {
    markers: &'a [String],
    value: &'a T,
}
#[derive(Deserialize)]
struct Entry<T> {
    markers: Vec<String>,
    value: T,
}

pub(super) struct AccessCache {
    redis: Arc<SharedRedis>,
    prefix: String,
    lifetime: u64,
    // Never held across an await, so the blocking lock is enough.
    paused_until: Mutex<Option<Instant>>,
}
impl AccessCache {
    pub fn new(
        redis: Arc<SharedRedis>,
        namespace: &str,
    ) -> std::result::Result<Self, &'static str> {
        let lifetime = env::var("ACCESS_CACHE_TTL_SECONDS")
            .unwrap_or_else(|_| "60".to_owned())
            .parse()
            .ok()
            .filter(|seconds| (1..=300).contains(seconds))
            .ok_or("ACCESS_CACHE_TTL_SECONDS must be between 1 and 300")?;
        Ok(Self {
            redis,
            prefix: format!("{namespace}:access:v2"),
            lifetime,
            paused_until: Mutex::default(),
        })
    }

    /// `load` borrows from the caller and runs at most once.
    pub async fn get<T: Serialize + DeserializeOwned>(
        &self,
        value: &str,
        markers: &[&str],
        load: impl Future<Output = Result<T>>,
    ) -> Result<T> {
        if self.paused() {
            return load.await;
        }
        let value_key = format!("{}:value:{value}", self.prefix);
        let mut keys: Vec<String> = markers.iter().map(|name| self.marker(name)).collect();
        keys.push(value_key.clone());
        let Some(mut found) = self.read(&keys).await else {
            // Never grant access from a failed read. Skip Redis briefly so an outage adds little delay.
            self.pause();
            return load.await;
        };
        let stored = found.pop().flatten();
        let current: Vec<String> = found.into_iter().map(Option::unwrap_or_default).collect();
        if let Some(raw) = stored
            && let Ok(entry) = serde_json::from_str::<Entry<T>>(&raw)
            && entry.markers == current
        {
            return Ok(entry.value);
        }
        // Errors return here, so a missing user or session is never cached.
        let loaded = load.await?;
        let entry = Written {
            markers: &current,
            value: &loaded,
        };
        if let Ok(raw) = serde_json::to_string(&entry) {
            let spread = u64::from(Uuid::new_v4().as_bytes()[0]) % (self.lifetime / 10 + 1);
            let seconds = self.lifetime - spread;
            if !self.write(&value_key, &raw, seconds, READ_LIMIT).await {
                self.pause();
            }
        }
        Ok(loaded)
    }

    /// Call after the commit. The change is already saved, so this reports failures only in logs.
    pub async fn clear(&self, name: &str) {
        let key = self.marker(name);
        let marker = id();
        for attempt in 1..=CLEAR_ATTEMPTS {
            let seconds = self.lifetime + MARKER_GRACE;
            if self.write(&key, &marker, seconds, CLEAR_LIMIT).await {
                return;
            }
            tracing::error!(
                attempt,
                stale_for_at_most_seconds = self.lifetime,
                "access cache could not be cleared"
            );
        }
    }

    async fn read(&self, keys: &[String]) -> Option<Vec<Option<String>>> {
        let work = async {
            let mut connection = self.redis.connection().await?;
            connection.mget::<_, Vec<Option<String>>>(keys).await
        };
        match tokio::time::timeout(READ_LIMIT, work).await {
            Ok(Ok(found)) if found.len() == keys.len() => Some(found),
            _ => {
                self.redis.forget();
                None
            }
        }
    }

    async fn write(&self, key: &str, value: &str, seconds: u64, limit: Duration) -> bool {
        let work = async {
            let mut connection = self.redis.connection().await?;
            connection.set_ex::<_, _, ()>(key, value, seconds).await
        };
        let written = matches!(tokio::time::timeout(limit, work).await, Ok(Ok(())));
        if !written {
            self.redis.forget();
        }
        written
    }

    fn paused(&self) -> bool {
        self.paused_until
            .lock()
            .is_ok_and(|until| until.is_some_and(|end| Instant::now() < end))
    }

    fn pause(&self) {
        tracing::warn!("access cache unavailable; using database");
        if let Ok(mut until) = self.paused_until.lock() {
            *until = Some(Instant::now() + PAUSE);
        }
    }

    fn marker(&self, name: &str) -> String {
        format!("{}:marker:{name}", self.prefix)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use access::ROLES;

    fn instance(url: &str, namespace: &str) -> AccessCache {
        let client = redis::Client::open(url).expect("fixture URL");
        let redis = Arc::new(SharedRedis::new(client));
        AccessCache::new(redis, namespace).expect("valid lifetime")
    }

    async fn value(cache: &AccessCache, database: &str) -> String {
        cache
            .get("role:a", &[ROLES], async { Ok(database.to_owned()) })
            .await
            .expect("load succeeds")
    }

    #[tokio::test]
    async fn an_outage_reads_the_database() {
        let down = instance("redis://127.0.0.1:1", "outage");
        assert_eq!(value(&down, "granted").await, "granted");
        assert_eq!(value(&down, "revoked").await, "revoked");
        down.clear(ROLES).await;
    }

    #[tokio::test]
    #[ignore = "requires TEST_REDIS_URL"]
    async fn changes_reach_other_instances_and_old_reads_cannot_restore_access() {
        let url = env::var("TEST_REDIS_URL").expect("TEST_REDIS_URL");
        let namespace = format!("access-{}", id());
        let (first, second) = (instance(&url, &namespace), instance(&url, &namespace));
        // Open both connections before the timed reads.
        first.clear(ROLES).await;
        second.clear(ROLES).await;
        assert_eq!(value(&first, "granted").await, "granted");
        assert_eq!(value(&second, "ignored").await, "granted");

        // Another instance commits a change while this request still holds the old row.
        first.clear(ROLES).await;
        let slow = first.get("role:a", &[ROLES], async {
            second.clear(ROLES).await;
            Ok("granted".to_owned())
        });
        assert_eq!(slow.await.expect("load succeeds"), "granted");
        assert_eq!(value(&second, "revoked").await, "revoked");
        assert_eq!(value(&first, "ignored").await, "revoked");

        // Failed loads are not cached.
        second.clear(ROLES).await;
        let missing = first
            .get::<String>("role:a", &[ROLES], async { Err(UNAUTHORIZED) })
            .await;
        assert!(missing.is_err());
        assert_eq!(value(&first, "granted").await, "granted");
    }
}
