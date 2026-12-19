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
    routing::{get, post},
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

#[derive(Debug)]
struct Failure(StatusCode);
impl IntoResponse for Failure {
    fn into_response(self) -> Response {
        let reason = self.0.canonical_reason().unwrap_or("Error");
        (self.0, Json(crate::failure(self.0, reason))).into_response()
    }
}
impl From<sqlx::Error> for Failure {
    fn from(e: sqlx::Error) -> Self {
        if e.as_database_error()
            .is_some_and(|db| db.is_unique_violation() || db.is_foreign_key_violation())
        {
            Self(StatusCode::CONFLICT)
        } else {
            Self(StatusCode::SERVICE_UNAVAILABLE)
        }
    }
}
type Result<T> = std::result::Result<T, Failure>;
const BAD: Failure = Failure(StatusCode::BAD_REQUEST);
const DENIED: Failure = Failure(StatusCode::FORBIDDEN);
const UNAUTHORIZED: Failure = Failure(StatusCode::UNAUTHORIZED);
// @feature:rbac || uploads || notifications:start
const MISSING: Failure = Failure(StatusCode::NOT_FOUND);
// @feature:rbac || uploads || notifications:end
const BUSY: Failure = Failure(StatusCode::SERVICE_UNAVAILABLE);
fn data(value: Value) -> Json<Value> {
    Json(json!({"success":true,"data":value}))
}

macro_rules! pg {
    ($pg:literal,$my:literal) => {
        $pg
    };
}
macro_rules! my {
    ($pg:literal,$my:literal) => {
        $my
    };
}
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
#[path = "roles.rs"]
mod roles;
// @feature:rbac:end
// @feature:rbac || uploads || notifications:start
use identity::principal;
// @feature:rbac || uploads || notifications:end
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
    // @feature:uploads:end
    // @feature:redis:start
    redis: Option<redis::Client>,
    namespace: Arc<String>,
    // @feature:redis:end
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
            Some(
                redis::Client::open(env::var("REDIS_URL").map_err(|_| "missing REDIS_URL")?)
                    .map_err(|_| "invalid REDIS_URL")?,
            )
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
            // @feature:redis:end
            // @feature:auth:start
            idle,
            absolute,
            // @feature:auth:end
        })
    }
    // @feature:auth:start
    pub fn routes(self) -> Router {
        let mut routes = Router::new();
        if enabled("auth") {
            routes = routes
                .route("/api/auth/register", post(identity::register))
                .route("/api/auth/login", post(identity::login))
                .route("/api/auth/me", get(identity::me))
                .route("/api/auth/refresh", post(identity::refresh))
                .route("/api/auth/logout", post(identity::logout));
        }
        // @feature:rbac:start
        if enabled("rbac") {
            routes = routes
                .route("/api/roles", get(roles::list).post(roles::create))
                .route(
                    "/api/roles/{id}",
                    get(roles::get_one)
                        .patch(roles::update)
                        .delete(roles::remove),
                )
                .route("/api/roles/{id}/permissions", post(roles::assign))
                .route("/api/users", get(roles::users))
                .route("/api/users/{id}", get(roles::user).patch(roles::membership))
                .route("/api/permissions", get(roles::permissions))
        }
        // @feature:rbac:end
        // @feature:notifications:start
        if enabled("notifications") {
            routes = routes
                .route(
                    "/api/notifications",
                    get(messages::list).post(messages::create),
                )
                .route("/api/notifications/stream", get(messages::stream))
                .route(
                    "/api/notifications/{id}/read",
                    axum::routing::patch(messages::read),
                )
        }
        // @feature:notifications:end
        // @feature:uploads:start
        if enabled("uploads") {
            routes = routes
                .route(
                    "/api/upload",
                    post(files::upload).layer(axum::extract::DefaultBodyLimit::max(1_100_000)),
                )
                .route("/api/upload/{id}", get(files::metadata))
        }
        // @feature:uploads:end
        routes.with_state(self)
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
