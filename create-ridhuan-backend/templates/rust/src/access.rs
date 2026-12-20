//! Routes and their access rules are registered together, so a route cannot
//! exist without one. Handlers take `User` and never check access themselves.
use super::*;
use axum::{
    extract::{FromRequestParts, Request},
    handler::Handler,
    http::request::Parts,
    middleware::{self, Next},
    routing::{MethodFilter, on},
};
use serde::{Serialize, de::DeserializeOwned};

/// Renaming a role or changing its grants can affect any session, so roles share a marker.
pub(super) const ROLES: &str = "roles";

#[derive(Clone)]
pub(super) struct User {
    pub id: String,
    pub email: String,
    pub role_id: String,
    pub role: String,
}
// @feature:rbac || notifications:start
impl User {
    /// Permissions decide access. Use this only where the role itself matters.
    pub fn is_admin(&self) -> bool {
        self.role_id == identity::ADMIN
    }
}
// @feature:rbac || notifications:end
impl<S: Send + Sync> FromRequestParts<S> for User {
    type Rejection = Failure;

    /// A handler that needs a user but was registered as `Public` is refused here.
    async fn from_request_parts(parts: &mut Parts, _: &S) -> Result<Self> {
        parts.extensions.remove().ok_or(UNAUTHORIZED)
    }
}

#[derive(Clone, Copy)]
pub(super) enum Access {
    Public,
    User,
    // @feature:rbac || notifications:start
    Permission(&'static str),
    // @feature:rbac || notifications:end
}

#[derive(Clone, Copy)]
pub(super) struct Endpoint {
    method: MethodFilter,
    path: &'static str,
    access: Access,
    live: bool,
}
impl Endpoint {
    const fn new(method: MethodFilter, path: &'static str, access: Access) -> Self {
        Self {
            method,
            path,
            access,
            live: false,
        }
    }
    pub const fn get(path: &'static str, access: Access) -> Self {
        Self::new(MethodFilter::GET, path, access)
    }
    pub const fn post(path: &'static str, access: Access) -> Self {
        Self::new(MethodFilter::POST, path, access)
    }
    // @feature:rbac || notifications:start
    pub const fn patch(path: &'static str, access: Access) -> Self {
        Self::new(MethodFilter::PATCH, path, access)
    }
    // @feature:rbac || notifications:end
    // @feature:rbac:start
    pub const fn delete(path: &'static str, access: Access) -> Self {
        Self::new(MethodFilter::DELETE, path, access)
    }
    // @feature:rbac:end
    /// Always check access in the database. Set this on payments and refunds too.
    pub const fn live(mut self) -> Self {
        self.live = true;
        self
    }
}

pub(super) struct Routes {
    app: App,
    router: Router<App>,
}
impl Routes {
    pub fn new(app: App) -> Self {
        Self {
            app,
            router: Router::new(),
        }
    }
    pub fn add<H, T>(mut self, endpoint: Endpoint, handler: H) -> Self
    where
        H: Handler<T, App>,
        T: 'static,
    {
        let rule = middleware::from_fn_with_state((self.app.clone(), endpoint), authorize);
        let route = on(endpoint.method, handler).route_layer(rule);
        self.router = self.router.route(endpoint.path, route);
        self
    }
    pub fn finish(self) -> Router {
        self.router.with_state(self.app)
    }
}

async fn authorize(
    State((app, endpoint)): State<(App, Endpoint)>,
    mut request: Request,
    next: Next,
) -> Result<Response> {
    if matches!(endpoint.access, Access::Public) {
        return Ok(next.run(request).await);
    }
    let user = identity::principal(&app, request.headers(), endpoint.live).await?;
    match endpoint.access {
        // @feature:rbac || notifications:start
        Access::Permission(name) => {
            if !permitted(&app, &user, name, endpoint.live).await? {
                return Err(DENIED);
            }
        }
        // @feature:rbac || notifications:end
        Access::Public | Access::User => {}
    }
    request.extensions_mut().insert(user);
    Ok(next.run(request).await)
}

// @feature:rbac || notifications:start
/// The role's stored grants decide. Without the rbac feature only administrators pass.
async fn permitted(app: &App, user: &User, name: &str, live: bool) -> Result<bool> {
    // @feature:rbac:start
    if enabled("rbac") {
        return roles::allowed(app, user, name, live).await;
    }
    // @feature:rbac:end
    let _ = (app, name, live);
    Ok(user.is_admin())
}

// @feature:rbac || notifications:end
/// Reads access facts through the cache when the feature is on and the endpoint is not live.
pub(super) async fn cached<T: Serialize + DeserializeOwned>(
    app: &App,
    value: &str,
    markers: &[&str],
    live: bool,
    load: impl Future<Output = Result<T>>,
) -> Result<T> {
    // @feature:redis:start
    if !live && let Some(cache) = &app.cache {
        return cache.get(value, markers, load).await;
    }
    // @feature:redis:end
    let _ = (app, value, markers, live);
    load.await
}
