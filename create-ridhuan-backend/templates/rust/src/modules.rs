use crate::store::Store;
use std::sync::Arc;

// @feature:auth || redis || otel:start
use crate::selection::FEATURES;
use std::env;

pub(crate) fn enabled(name: &str) -> bool {
    FEATURES.contains(&name)
}
// @feature:auth || redis || otel:end
// @feature:auth:start
use axum::{
    Json, Router,
    extract::State,
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
};
use serde_json::{Value, json};
use std::time::{SystemTime, UNIX_EPOCH};
use tokio::sync::Semaphore;
use uuid::Uuid;

fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64
}
fn id() -> String {
    Uuid::new_v4().to_string()
}

/// The message is shown to people, so it never carries internal details.
#[derive(Debug)]
struct Failure(StatusCode, &'static str);
impl IntoResponse for Failure {
    fn into_response(self) -> Response {
        let reason = self.0.canonical_reason().unwrap_or("Error");
        (self.0, Json(crate::explained(self.1, reason))).into_response()
    }
}
impl From<sqlx::Error> for Failure {
    fn from(e: sqlx::Error) -> Self {
        match e.as_database_error() {
            Some(db) if db.is_unique_violation() => TAKEN,
            Some(db) if db.is_foreign_key_violation() => IN_USE,
            _ => {
                tracing::error!(error = %e, "database request failed");
                BUSY
            }
        }
    }
}
type Result<T> = std::result::Result<T, Failure>;
const BAD: Failure = Failure(StatusCode::BAD_REQUEST, "Check the submitted values");
const DENIED: Failure = Failure(StatusCode::FORBIDDEN, "You do not have access to this");
const UNAUTHORIZED: Failure = Failure(StatusCode::UNAUTHORIZED, "Sign in to continue");
// @feature:rbac || uploads || notifications:start
const MISSING: Failure = Failure(StatusCode::NOT_FOUND, "Not found");
// @feature:rbac || uploads || notifications:end
const TAKEN: Failure = Failure(StatusCode::CONFLICT, "This value is already in use");
const IN_USE: Failure = Failure(StatusCode::CONFLICT, "This item is still in use");
const CROWDED: Failure = Failure(StatusCode::TOO_MANY_REQUESTS, "Too many requests");
const BUSY: Failure = Failure(StatusCode::SERVICE_UNAVAILABLE, "Service unavailable");
fn data(value: Value) -> Json<Value> {
    Json(json!({"success":true,"data":value}))
}
// @feature:rbac || uploads || notifications:start
/// Returns the form that is stored, so a lookup never misses because of letter case.
fn uuid(raw: &str) -> Result<String> {
    let parsed = Uuid::parse_str(raw).ok().filter(|_| raw.len() == 36);
    parsed.map(|id| id.to_string()).ok_or(BAD)
}
// @feature:rbac || uploads || notifications:end
// @feature:rbac || notifications:start
/// Trimmed text with 1 to `maximum` characters. PostgreSQL cannot store NUL.
fn text(raw: &str, maximum: usize) -> Result<String> {
    let text = raw.trim();
    if text.is_empty() || text.chars().count() > maximum || text.contains('\0') {
        return Err(BAD);
    }
    Ok(text.to_owned())
}
// @feature:rbac || notifications:end
/// For optional fields: they may be missing, but `null` is refused.
fn present<'de, D, T>(source: D) -> std::result::Result<Option<T>, D::Error>
where
    D: serde::Deserializer<'de>,
    T: serde::Deserialize<'de>,
{
    T::deserialize(source).map(Some)
}

macro_rules! pg {
    ($pg:expr,$my:expr) => {
        $pg
    };
}
macro_rules! my {
    ($pg:expr,$my:expr) => {
        $my
    };
}
// @feature:rbac || uploads || notifications:start
// Columns hold Unix seconds. The API sends ISO 8601 in UTC.
macro_rules! pg_time {
    ($column:literal) => {
        concat!(
            "to_char(to_timestamp(",
            $column,
            ") AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"')"
        )
    };
}
macro_rules! my_time {
    ($column:literal) => {
        concat!(
            "DATE_FORMAT('1970-01-01' + INTERVAL ",
            $column,
            " SECOND,'%Y-%m-%dT%H:%i:%sZ')"
        )
    };
}
// @feature:rbac || uploads || notifications:end
macro_rules! database {
    ($store:expr,$pool:ident,$sql:ident,$body:block) => {
        match &$store {
            Store::Postgres($pool) => {
                use pg as $sql;
                $body
            }
            Store::MySql($pool) => {
                use my as $sql;
                $body
            }
        }
    };
}
macro_rules! audit {
    ($tx:expr,$sql:ident,$actor:expr,$event:literal) => {
        let _ = &$actor;
        // @feature:audit:start
        if enabled("audit") {
            sqlx::query($sql!(
                "INSERT INTO activity_logs(id,actor,action_name,created_at) VALUES($1,$2,$3,$4)",
                "INSERT INTO activity_logs(id,actor,action_name,created_at) VALUES(?,?,?,?)"
            ))
            .bind(id())
            .bind($actor)
            .bind($event)
            .bind(now())
            .execute(&mut *$tx)
            .await?;
        }
        // @feature:audit:end
    };
}

#[path = "access.rs"]
mod access;
// @feature:redis:start
#[path = "cache.rs"]
mod cache;
// @feature:redis:end
// @feature:uploads:start
#[path = "files.rs"]
mod files;
// @feature:uploads:end
#[path = "identity.rs"]
mod identity;
// @feature:email-worker:start
#[path = "mail.rs"]
mod mail;
// @feature:email-worker:end
// @feature:notifications:start
#[path = "messages.rs"]
mod messages;
// @feature:notifications:end
// @feature:rbac:start
#[macro_use]
#[path = "privilege.rs"]
mod privilege;
#[path = "roles.rs"]
mod roles;
#[path = "users.rs"]
mod users;
// @feature:rbac:end
use access::{Access, Endpoint, Routes, User};
// @feature:auth:end
#[path = "runtime.rs"]
mod runtime;

#[derive(Clone)]
pub struct App {
    store: Store,
    // @feature:auth:start
    secret: Arc<String>,
    hashes: Arc<Semaphore>,
    // @feature:auth:end
    pub draining: Arc<std::sync::atomic::AtomicBool>,
    // @feature:notifications:start
    streams: Arc<Semaphore>,
    users: Arc<std::sync::Mutex<std::collections::HashMap<String, usize>>>,
    // @feature:notifications:end
    // @feature:uploads:start
    uploads: Option<Arc<dyn object_store::ObjectStore>>,
    upload_limit: usize,
    // @feature:uploads:end
    // @feature:redis:start
    redis: Option<Arc<runtime::SharedRedis>>,
    namespace: Arc<String>,
    quota: runtime::Quota,
    // @feature:redis:end
    // @feature:auth && redis:start
    cache: Option<Arc<cache::AccessCache>>,
    // @feature:auth && redis:end
    // @feature:auth:start
    idle: i64,
    absolute: i64,
    // @feature:auth:end
}

impl App {
    pub fn new(store: Store) -> std::result::Result<Self, &'static str> {
        // @feature:auth:start
        let secret = env::var("JWT_SECRET").unwrap_or_default();
        if enabled("auth")
            && (secret.len() < 32
                || secret
                    .chars()
                    .collect::<std::collections::HashSet<_>>()
                    .len()
                    < 10
                || ["changeme", "placeholder", "example", "replace"]
                    .iter()
                    .any(|s| secret.to_lowercase().contains(s)))
        {
            return Err("configure a random JWT_SECRET of at least 32 bytes");
        }
        // @feature:auth:end
        // @feature:redis:start
        let redis = if enabled("redis") {
            let url = env::var("REDIS_URL").map_err(|_| "missing REDIS_URL")?;
            let client = redis::Client::open(url).map_err(|_| "invalid REDIS_URL")?;
            Some(Arc::new(runtime::SharedRedis::new(client)))
        } else {
            None
        };
        let namespace = env::var("REDIS_NAMESPACE").unwrap_or_default();
        if redis.is_some()
            && (namespace.is_empty()
                || namespace.len() > 80
                || !namespace
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"_-".contains(&b)))
        {
            return Err("invalid REDIS_NAMESPACE");
        }
        // @feature:redis:end
        // @feature:auth && redis:start
        let cache = redis
            .clone()
            .map(|shared| cache::AccessCache::new(shared, &namespace).map(Arc::new))
            .transpose()?;
        // @feature:auth && redis:end
        // @feature:auth:start
        let days = |key: &str, default: &str| {
            env::var(key)
                .unwrap_or_else(|_| default.to_owned())
                .parse::<i64>()
                .ok()
                .filter(|x| (1..=365).contains(x))
                .map(|x| x * 86400)
                .ok_or("invalid refresh duration")
        };
        let idle = days("REFRESH_TOKEN_IDLE_DAYS", "7")?;
        let absolute = days("REFRESH_TOKEN_ABSOLUTE_DAYS", "30")?;
        if idle > absolute {
            return Err("refresh idle exceeds absolute lifetime");
        }
        // @feature:auth:end
        Ok(Self {
            draining: Default::default(),
            // @feature:uploads:start
            uploads: if enabled("uploads") {
                Some(files::storage()?)
            } else {
                None
            },
            upload_limit: files::limit()?,
            // @feature:uploads:end
            store,
            // @feature:auth:start
            secret: Arc::new(secret),
            hashes: Arc::new(Semaphore::new(4)),
            // @feature:auth:end
            // @feature:notifications:start
            streams: Arc::new(Semaphore::new(64)),
            users: Default::default(),
            // @feature:notifications:end
            // @feature:redis:start
            redis,
            namespace: Arc::new(namespace),
            quota: runtime::Quota::from_env()?,
            // @feature:redis:end
            // @feature:auth && redis:start
            cache,
            // @feature:auth && redis:end
            // @feature:auth:start
            idle,
            absolute,
            // @feature:auth:end
        })
    }
    // @feature:auth:start
    pub fn routes(self) -> Router {
        // @feature:uploads:start
        let upload_limit = self.upload_limit;
        // @feature:uploads:end
        let mut routes = Routes::new(self);
        if enabled("auth") {
            routes = routes
                .add(
                    Endpoint::post("/api/auth/register", Access::Public),
                    identity::register,
                )
                .add(
                    Endpoint::post("/api/auth/login", Access::Public),
                    identity::login,
                )
                .add(
                    Endpoint::get("/api/auth/me", Access::User).live(),
                    identity::me,
                )
                .add(
                    Endpoint::post("/api/auth/refresh", Access::Public),
                    identity::refresh,
                )
                .add(
                    Endpoint::post("/api/auth/logout", Access::Public),
                    identity::logout,
                );
        }
        // @feature:rbac:start
        if enabled("rbac") {
            let manage = Access::Permission("manage_users");
            routes = routes
                .add(Endpoint::get("/api/users", manage), users::list)
                .add(Endpoint::post("/api/users", manage).live(), users::create)
                .add(Endpoint::get("/api/users/{id}", manage), users::get_one)
                .add(
                    Endpoint::patch("/api/users/{id}", manage).live(),
                    users::update,
                )
                .add(
                    Endpoint::delete("/api/users/{id}", manage).live(),
                    users::remove,
                );
            let manage = Access::Permission("manage_roles");
            routes = routes
                .add(Endpoint::get("/api/roles", manage), roles::list)
                .add(Endpoint::post("/api/roles", manage).live(), roles::create)
                .add(Endpoint::get("/api/roles/{id}", manage), roles::get_one)
                .add(
                    Endpoint::patch("/api/roles/{id}", manage).live(),
                    roles::update,
                )
                .add(
                    Endpoint::delete("/api/roles/{id}", manage).live(),
                    roles::remove,
                )
                .add(
                    Endpoint::post("/api/roles/{id}/permissions", manage).live(),
                    roles::assign,
                );
            let manage = Access::Permission("manage_permissions");
            routes = routes
                .add(
                    Endpoint::get("/api/permissions", manage),
                    roles::permissions,
                )
                .add(
                    Endpoint::post("/api/permissions", manage).live(),
                    roles::create_permission,
                )
                .add(
                    Endpoint::get("/api/permissions/{id}", manage),
                    roles::permission,
                )
                .add(
                    Endpoint::patch("/api/permissions/{id}", manage).live(),
                    roles::rename_permission,
                )
                .add(
                    Endpoint::delete("/api/permissions/{id}", manage).live(),
                    roles::remove_permission,
                );
        }
        // @feature:rbac:end
        // @feature:notifications:start
        if enabled("notifications") {
            let send = Access::Permission("manage_notifications");
            routes = routes
                .add(
                    Endpoint::get("/api/notifications", Access::User),
                    messages::list,
                )
                .add(Endpoint::post("/api/notifications", send), messages::create)
                .add(
                    Endpoint::get("/api/notifications/stream", Access::User),
                    messages::stream,
                )
                .add(
                    Endpoint::patch("/api/notifications/{id}/read", Access::User),
                    messages::read,
                );
        }
        // @feature:notifications:end
        // @feature:uploads:start
        if enabled("uploads") {
            let access = Access::User;
            // @feature:rbac:start
            let access = if enabled("rbac") {
                Access::Permission("manage_uploads")
            } else {
                access
            };
            // @feature:rbac:end
            // The extra room is for the multipart headers.
            let limit = axum::extract::DefaultBodyLimit::max(upload_limit + 65_536);
            routes = routes
                .add(
                    Endpoint::post("/api/upload", access),
                    axum::handler::Handler::layer(files::upload, limit),
                )
                .add(Endpoint::get("/api/upload/{id}", access), files::metadata);
        }
        // @feature:uploads:end
        routes.finish()
    }
    pub async fn seed(store: &Store) -> std::result::Result<(), &'static str> {
        if !enabled("auth") {
            return Err("auth is disabled");
        }
        identity::seed(store).await.map_err(|_| "admin seed failed")
    }
    // @feature:auth:end
    // @feature:uploads:start
    pub async fn recover_uploads(store: &Store) -> std::result::Result<(), &'static str> {
        if !enabled("uploads") {
            return Err("uploads disabled");
        }
        files::recover(store).await
    }
    // @feature:uploads:end
    // @feature:email-worker:start
    pub async fn worker(
        store: &Store,
        draining: &std::sync::atomic::AtomicBool,
    ) -> std::result::Result<(), &'static str> {
        if !enabled("email-worker") {
            return Err("worker is disabled");
        }
        mail::run(store, draining).await
    }
    // @feature:email-worker:end
}
// @feature:redis || otel:start
pub use runtime::guard;
// @feature:redis || otel:end
// @feature:otel:start
pub use runtime::telemetry;
// @feature:otel:end
