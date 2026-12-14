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
use redis::AsyncCommands;
use std::{net::SocketAddr, time::Duration};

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
async fn allow(client: &redis::Client, key: String) -> redis::RedisResult<i64> {
    let mut conn = client.get_multiplexed_async_connection().await?;
    redis::Script::new("local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],60) end; return n").key(key).invoke_async(&mut conn).await
}
// @feature:redis:end
// @feature:redis || otel:start
pub async fn guard(State(_app): State<App>, request: Request, next: Next) -> Response {
    // @feature:redis:start
    if let Some(client) = &_app.redis
        && request.uri().path().starts_with("/api/")
    {
        let Some(ConnectInfo(addr)) = request.extensions().get::<ConnectInfo<SocketAddr>>() else {
            return StatusCode::SERVICE_UNAVAILABLE.into_response();
        };
        let key = format!("{}:quota:{}", _app.namespace, addr.ip());
        match tokio::time::timeout(Duration::from_secs(1), allow(client, key)).await {
            Ok(Ok(n)) if n <= 120 => {}
            Ok(Ok(_)) => return StatusCode::TOO_MANY_REQUESTS.into_response(),
            _ => return StatusCode::SERVICE_UNAVAILABLE.into_response(),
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
        if let Some(client) = &self.redis {
            let key = format!("{}:catalog:v1:{id}", self.namespace);
            let mut conn = client
                .get_multiplexed_async_connection()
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
