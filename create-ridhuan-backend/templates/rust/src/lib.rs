#![forbid(unsafe_code)]
pub mod modules;
pub mod selection;
pub mod store;
use axum::{
    Json, Router,
    body::Body,
    extract::{Path, Request, State},
    http::{HeaderValue, StatusCode, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::get,
};
use modules::App;
use serde_json::{Value, json};
use std::time::{Duration, Instant};
use store::Store;

type Reply = (StatusCode, Json<Value>);
// `success` and `message` match the other backends. `error` stays for existing clients.
fn failure(status: StatusCode, error: &str) -> Value {
    explained(status.canonical_reason().unwrap_or("Error"), error)
}
fn explained(message: &str, error: &str) -> Value {
    json!({"success":false,"message":message,"error":error})
}
fn unavailable() -> Reply {
    let status = StatusCode::SERVICE_UNAVAILABLE;
    (status, Json(failure(status, "unavailable")))
}
// Axum rejects bad input, unknown routes and wrong methods with plain text or an empty body.
fn enveloped(response: Response) -> Response {
    let status = response.status();
    let json = response
        .headers()
        .get(header::CONTENT_TYPE)
        .is_some_and(|v| v.as_bytes().starts_with(b"application/json"));
    if json || !(status.is_client_error() || status.is_server_error()) {
        return response;
    }
    let reason = status.canonical_reason().unwrap_or("Error");
    let (mut parts, _) = response.into_parts();
    parts.headers.remove(header::CONTENT_LENGTH);
    parts.headers.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/json"),
    );
    Response::from_parts(parts, Body::from(failure(status, reason).to_string()))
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
async fn catalog(State(store): State<App>, Path(id): Path<i32>) -> Reply {
    match store.title(id).await {
        Ok(Some(title)) => (StatusCode::OK, Json(json!({"id":id,"title":title}))),
        Ok(None) => {
            let status = StatusCode::NOT_FOUND;
            (status, Json(failure(status, "not_found")))
        }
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
    // A file needs time to arrive over a slow connection.
    let is_upload = request.method() == "POST" && request.uri().path() == "/api/upload";
    let deadline = Duration::from_secs(if is_upload { 60 } else { 6 });
    let mut response = match tokio::time::timeout(deadline, next.run(request)).await {
        Ok(response) => enveloped(response),
        Err(_) => unavailable().into_response(),
    };
    if let Ok(value) = HeaderValue::from_str(&id.to_string()) {
        response.headers_mut().insert("x-request-id", value);
    }
    // @feature:!otel && !redis:start
    response
        .headers_mut()
        .entry("cache-control")
        .or_insert(HeaderValue::from_static("no-store"));
    // @feature:!otel && !redis:end
    response.headers_mut().insert(
        "x-content-type-options",
        HeaderValue::from_static("nosniff"),
    );
    tracing::info!(request_id=%id,status=response.status().as_u16(),duration_ms=started.elapsed().as_millis() as u64,"request");
    response
}

pub fn router(store: Store, app: App) -> Router {
    Router::new()
        .route("/health", get(live))
        .route("/live", get(live))
        .route("/ready", get(ready))
        .with_state(store)
        .merge(
            Router::new()
                .route("/api/catalog/{id}", get(catalog))
                .with_state(app.clone()),
        )
        // @feature:auth:start
        .merge(app.clone().routes())
        // @feature:auth:end
        // @feature:redis || otel:start
        .layer(middleware::from_fn_with_state(app, modules::guard))
        // @feature:redis || otel:end
        .layer(middleware::from_fn(request_context))
}
