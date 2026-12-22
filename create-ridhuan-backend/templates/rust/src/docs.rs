//! Serves docs/openapi.json and a page to read it. Off in production unless asked for,
//! because the document lists every route.
use axum::{
    Router,
    http::{HeaderMap, HeaderName, HeaderValue, header},
    response::Html,
    routing::get,
};
use std::env;

const DOCUMENT: &str = include_str!("../docs/openapi.json");
// Integrity hashes stop a changed CDN file from running. Update them with the version.
const PAGE: &str = r##"<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>API documentation</title>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.34.1/swagger-ui.css" integrity="sha384-4c3vsE5f+trhFyHrFrLM1fFGUn531NIaC7dcqEWIJdoRQJ5CkJbSuSCwXLpaS1KF" crossorigin="anonymous">
</head>
<body>
<div id="swagger-ui"></div>
<script src="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.34.1/swagger-ui-bundle.js" integrity="sha384-XFYN47VzPiDY6qPtxYKg0nqUeW/upo20xf1j2SUE7gT/i35FJB4cuS/71Iegzk8Z" crossorigin="anonymous"></script>
<script src="/docs/start.js"></script>
</body>
</html>
"##;
const START: &str = r##"SwaggerUIBundle({ url: "/docs/openapi.json", dom_id: "#swagger-ui", deepLinking: true });"##;
const POLICY: &str = "default-src 'self'; script-src 'self' https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; img-src 'self' data:; frame-ancestors 'none'; base-uri 'self'";

fn enabled(setting: Option<&str>, environment: Option<&str>) -> Result<bool, &'static str> {
    match setting {
        None | Some("") => Ok(environment != Some("production")),
        Some("true") => Ok(true),
        Some("false") => Ok(false),
        Some(_) => Err("DOCS_ENABLED must be true or false"),
    }
}

fn typed(content: &'static str) -> [(HeaderName, HeaderValue); 1] {
    [(header::CONTENT_TYPE, HeaderValue::from_static(content))]
}

async fn page() -> (HeaderMap, Html<&'static str>) {
    let mut headers = HeaderMap::new();
    headers.insert(
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_static(POLICY),
    );
    (headers, Html(PAGE))
}

pub fn routes() -> Result<Router, &'static str> {
    let setting = env::var("DOCS_ENABLED").ok();
    let environment = env::var("APP_ENV").ok();
    if !enabled(setting.as_deref(), environment.as_deref())? {
        return Ok(Router::new());
    }
    Ok(Router::new()
        .route("/docs", get(page))
        .route(
            "/docs/start.js",
            get(|| async { (typed("text/javascript"), START) }),
        )
        .route(
            "/docs/openapi.json",
            get(|| async { (typed("application/json"), DOCUMENT) }),
        ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn production_hides_the_documentation_unless_asked() {
        assert_eq!(enabled(None, None), Ok(true));
        assert_eq!(enabled(None, Some("production")), Ok(false));
        assert_eq!(enabled(Some("true"), Some("production")), Ok(true));
        assert_eq!(enabled(Some("false"), None), Ok(false));
        assert!(enabled(Some("yes"), None).is_err());
    }

    #[test]
    fn every_operation_is_documented() {
        let document: serde_json::Value =
            serde_json::from_str(DOCUMENT).unwrap_or(serde_json::Value::Null);
        let Some(paths) = document["paths"].as_object() else {
            panic!("invalid document");
        };
        let mut seen = std::collections::HashSet::new();
        for (path, item) in paths {
            for method in ["get", "post", "patch", "delete"] {
                let operation = &item[method];
                if operation.is_null() {
                    continue;
                }
                let id = operation["operationId"].as_str().unwrap_or_default();
                assert!(seen.insert(id.to_owned()), "{method} {path}: {id}");
                assert!(operation["summary"].is_string(), "{method} {path}");
                assert!(operation["tags"][0].is_string(), "{method} {path}");
                let has_errors = !path.starts_with("/api/")
                    || operation["responses"]["default"]["content"].is_object();
                assert!(has_errors, "{method} {path}");
            }
        }
    }
}
