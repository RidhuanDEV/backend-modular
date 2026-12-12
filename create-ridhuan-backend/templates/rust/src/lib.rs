#![forbid(unsafe_code)]
pub mod store;
use axum::{
    Json, Router,
    extract::{Path, Request, State},
    http::{HeaderValue, StatusCode},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::get,
};
use serde_json::{Value, json};
use std::time::{Duration, Instant};
use store::Store;

type Reply = (StatusCode, Json<Value>);
fn unavailable() -> Reply {
    (
        StatusCode::SERVICE_UNAVAILABLE,
        Json(json!({"error":"unavailable"})),
    )
}
async fn live() -> Json<Value> {
    Json(json!({"status":"ok"}))
}
async fn ready(State(store): State<Store>) -> Reply {
    if store.title(1).await.is_ok() {
        (StatusCode::OK, live().await)
    } else {
        unavailable()
    }
}
async fn catalog(State(store): State<Store>, Path(id): Path<i32>) -> Reply {
    match store.title(id).await {
        Ok(Some(title)) => (StatusCode::OK, Json(json!({"id":id,"title":title}))),
        Ok(None) => (StatusCode::NOT_FOUND, Json(json!({"error":"not_found"}))),
        Err(_) => unavailable(),
    }
}

async fn request_context(request: Request, next: Next) -> Response {
    let started = Instant::now();
    let id = request
        .headers()
        .get("x-request-id")
        .and_then(|h| h.to_str().ok())
        .and_then(|s| uuid::Uuid::parse_str(s).ok())
        .unwrap_or_else(uuid::Uuid::new_v4);
    let mut response = match tokio::time::timeout(Duration::from_secs(6), next.run(request)).await {
        Ok(response) => response,
        Err(_) => unavailable().into_response(),
    };
    if let Ok(value) = HeaderValue::from_str(&id.to_string()) {
        response.headers_mut().insert("x-request-id", value);
    }
    response.headers_mut().insert(
        "x-content-type-options",
        HeaderValue::from_static("nosniff"),
    );
    tracing::info!(request_id=%id,status=response.status().as_u16(),duration_ms=started.elapsed().as_millis() as u64,"request");
    response
}

pub fn router(store: Store) -> Router {
    Router::new()
        .route("/health", get(live))
        .route("/live", get(live))
        .route("/ready", get(ready))
        .route("/api/catalog/{id}", get(catalog))
        .layer(middleware::from_fn(request_context))
        .with_state(store)
}
