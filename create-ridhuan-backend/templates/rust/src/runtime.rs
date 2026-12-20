use super::*;
// @feature:redis || otel:start
use axum::{
    extract::{Request, State},
    middleware::Next,
    response::Response,
};
// @feature:redis || otel:end
// @feature:otel:start
use opentelemetry::{
    global,
    trace::{Span, Tracer},
};
use opentelemetry_sdk::trace::SdkTracerProvider;
// @feature:otel:end
// @feature:redis:start

use axum::{extract::ConnectInfo, http::StatusCode, response::IntoResponse};
use redis::{AsyncCommands, RedisResult, aio::MultiplexedConnection};
use std::{
    net::{IpAddr, SocketAddr},
    time::Duration,
};

// @feature:redis:end
// @feature:otel:start
pub fn telemetry() -> std::result::Result<Option<SdkTracerProvider>, &'static str> {
    if !enabled("otel") || env::var("OTEL_ENABLED").as_deref() != Ok("true") {
        return Ok(None);
    }
    if env::var("OTEL_EXPORTER_OTLP_ENDPOINT")
        .unwrap_or_default()
        .is_empty()
    {
        return Err("missing OTLP endpoint");
    }
    let exporter = opentelemetry_otlp::SpanExporter::builder()
        .with_http()
        .build()
        .map_err(|_| "invalid OTLP exporter")?;
    let provider = SdkTracerProvider::builder()
        .with_batch_exporter(exporter)
        .build();
    global::set_tracer_provider(provider.clone());
    Ok(Some(provider))
}
// @feature:otel:end
// @feature:redis:start
/// One multiplexed connection for the whole process. Cloning its handle is cheap.
pub(super) struct SharedRedis {
    client: redis::Client,
    open: tokio::sync::Mutex<Option<MultiplexedConnection>>,
}
impl SharedRedis {
    pub(super) fn new(client: redis::Client) -> Self {
        Self {
            client,
            open: tokio::sync::Mutex::default(),
        }
    }
    /// The lock covers only connecting, never a command. Callers set their own timeout.
    pub(super) async fn connection(&self) -> RedisResult<MultiplexedConnection> {
        let mut open = self.open.lock().await;
        if let Some(connection) = open.as_ref() {
            return Ok(connection.clone());
        }
        let connection = self.client.get_multiplexed_async_connection().await?;
        *open = Some(connection.clone());
        Ok(connection)
    }
    /// Call after a failed command, so the next caller connects again.
    pub(super) fn forget(&self) {
        if let Ok(mut open) = self.open.try_lock() {
            *open = None;
        }
    }
}
/// Requests per minute and client address.
#[derive(Clone, Copy)]
pub(super) struct Quota {
    maximum: i64,
    hops: usize,
}
impl Quota {
    pub(super) fn from_env() -> std::result::Result<Self, &'static str> {
        let maximum = env::var("RATE_LIMIT_MAX")
            .unwrap_or_else(|_| "120".to_owned())
            .parse()
            .ok()
            .filter(|n| (1..=1_000_000).contains(n))
            .ok_or("RATE_LIMIT_MAX must be between 1 and 1000000")?;
        let hops = env::var("TRUST_PROXY_HOPS")
            .unwrap_or_else(|_| "0".to_owned())
            .parse()
            .ok()
            .filter(|n| *n <= 10)
            .ok_or("TRUST_PROXY_HOPS must be between 0 and 10")?;
        Ok(Self { maximum, hops })
    }
    /// Each trusted proxy appends one address. Anything further left is the client's own claim.
    fn client(self, headers: &axum::http::HeaderMap, peer: IpAddr) -> IpAddr {
        let Some(place) = self.hops.checked_sub(1) else {
            return peer;
        };
        let forwarded: Vec<_> = headers
            .get_all("x-forwarded-for")
            .iter()
            .filter_map(|value| value.to_str().ok())
            .flat_map(|value| value.split(','))
            .collect();
        let found = forwarded.iter().rev().nth(place);
        found
            .and_then(|value| value.trim().parse().ok())
            .unwrap_or(peer)
    }
}
async fn allow(shared: &SharedRedis, key: String) -> RedisResult<i64> {
    let mut conn = shared.connection().await?;
    redis::Script::new("local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],60) end; return n").key(key).invoke_async(&mut conn).await
}
// @feature:redis:end
// @feature:redis || otel:start
pub async fn guard(State(_app): State<App>, request: Request, next: Next) -> Response {
    // @feature:redis:start
    if let Some(shared) = &_app.redis
        && request.uri().path().starts_with("/api/")
    {
        let Some(ConnectInfo(addr)) = request.extensions().get::<ConnectInfo<SocketAddr>>() else {
            return StatusCode::SERVICE_UNAVAILABLE.into_response();
        };
        let client = _app.quota.client(request.headers(), addr.ip());
        let key = format!("{}:quota:{client}", _app.namespace);
        match tokio::time::timeout(Duration::from_secs(1), allow(shared, key)).await {
            Ok(Ok(n)) if n <= _app.quota.maximum => {}
            Ok(Ok(_)) => return StatusCode::TOO_MANY_REQUESTS.into_response(),
            _ => {
                tracing::error!("rate limiter unavailable");
                shared.forget();
                return StatusCode::SERVICE_UNAVAILABLE.into_response();
            }
        }
    }
    // @feature:redis:end
    // @feature:otel:start
    let mut span = global::tracer("modular-rust").start("http.request");
    span.set_attribute(opentelemetry::KeyValue::new(
        "http.request.method",
        request.method().to_string(),
    ));
    // @feature:otel:end
    let mut response = next.run(request).await;
    response
        .headers_mut()
        .entry("cache-control")
        .or_insert(axum::http::HeaderValue::from_static("no-store"));
    // @feature:otel:start
    span.set_attribute(opentelemetry::KeyValue::new(
        "http.response.status_code",
        i64::from(response.status().as_u16()),
    ));
    span.end();
    // @feature:otel:end
    response
}
// @feature:redis || otel:end
impl App {
    pub async fn title(&self, id: i32) -> std::result::Result<Option<String>, sqlx::Error> {
        // @feature:redis:start
        if let Some(shared) = &self.redis {
            let key = format!("{}:catalog:v1:{id}", self.namespace);
            let mut conn = shared
                .connection()
                .await
                .map_err(|_| sqlx::Error::PoolTimedOut)?;
            if let Ok(Some(title)) = conn.get::<_, Option<String>>(&key).await {
                return Ok(Some(title));
            }
            let title = self.store.title(id).await?;
            if let Some(t) = &title {
                let _: redis::RedisResult<()> = conn.set_ex(key, t, 15).await;
            }
            return Ok(title);
        }
        // @feature:redis:end
        self.store.title(id).await
    }
}
// @feature:redis:start
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_trusted_proxies_name_the_client() {
        let peer = IpAddr::from([10, 0, 0, 1]);
        let mut headers = axum::http::HeaderMap::new();
        headers.insert(
            "x-forwarded-for",
            "1.1.1.1, 2.2.2.2".parse().expect("header"),
        );
        let seen = |hops, headers: &axum::http::HeaderMap| {
            Quota { maximum: 1, hops }.client(headers, peer).to_string()
        };
        assert_eq!(seen(0, &headers), "10.0.0.1");
        assert_eq!(seen(1, &headers), "2.2.2.2");
        assert_eq!(seen(2, &headers), "1.1.1.1");
        assert_eq!(seen(3, &headers), "10.0.0.1");
        headers.insert("x-forwarded-for", "unknown".parse().expect("header"));
        assert_eq!(seen(1, &headers), "10.0.0.1");
    }
}
// @feature:redis:end
