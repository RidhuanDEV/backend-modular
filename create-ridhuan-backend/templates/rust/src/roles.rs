use super::*;
use axum::extract::Path;
use identity::{ADMIN, MEMBER};
use serde::Deserialize;
use std::collections::HashSet;

const SYSTEM_ROLE: Failure = Failure(
    StatusCode::FORBIDDEN,
    "The admin and user roles cannot be created, renamed or deleted",
);
const SYSTEM_PERMISSION: Failure = Failure(
    StatusCode::FORBIDDEN,
    "Built-in permissions cannot be renamed or deleted",
);
const NO_PERMISSION: Failure = Failure(StatusCode::NOT_FOUND, "Permission not found");

/// Permission names of a role, straight from the database.
pub(super) async fn names(app: &App, role: &str) -> Result<Vec<String>> {
    Ok(database!(app.store, pool, q, {
        sqlx::query_scalar(q!(
            "SELECT p.name FROM role_permissions g JOIN permissions p ON p.id=g.permission_id WHERE g.role_id=$1 ORDER BY p.name",
            "SELECT p.name FROM role_permissions g JOIN permissions p ON p.id=g.permission_id WHERE g.role_id=? ORDER BY p.name"
        ))
        .bind(role)
        .fetch_all(pool)
        .await?
    }))
}
pub(super) async fn allowed(app: &App, user: &User, permission: &str, live: bool) -> Result<bool> {
    let role = &user.role_id;
    let granted = access::cached(
        app,
        &format!("role:{role}"),
        &[access::ROLES],
        live,
        names(app, role),
    )
    .await?;
    Ok(granted.iter().any(|name| name == permission))
}
/// Call after the commit of every change to roles, permissions or grants.
async fn changed(app: &App) {
    let _ = app;
    // @feature:redis:start
    if let Some(cache) = &app.cache {
        cache.clear(access::ROLES).await;
    }
    // @feature:redis:end
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Name {
    name: String,
}
fn role_name(input: &Name) -> Result<String> {
    let name = text(&input.name, 64)?;
    if matches!(name.as_str(), "admin" | "user") {
        return Err(SYSTEM_ROLE);
    }
    Ok(name)
}
fn custom(role: &str) -> Result<()> {
    if role == ADMIN || role == MEMBER {
        return Err(SYSTEM_ROLE);
    }
    Ok(())
}

type RoleRow = (String, String, Option<String>, Option<String>);
macro_rules! role_rows {
    ($executor:expr,$q:ident,$filter:expr) => {
        sqlx::query_as::<_, RoleRow>($q!(
            "SELECT r.id,r.name,p.id,p.name FROM roles r LEFT JOIN role_permissions g ON g.role_id=r.id LEFT JOIN permissions p ON p.id=g.permission_id WHERE ($1='' OR r.id=$2) ORDER BY r.name,r.id,p.name",
            "SELECT r.id,r.name,p.id,p.name FROM roles r LEFT JOIN role_permissions g ON g.role_id=r.id LEFT JOIN permissions p ON p.id=g.permission_id WHERE (?='' OR r.id=?) ORDER BY r.name,r.id,p.name"
        ))
        .bind($filter)
        .bind($filter)
        .fetch_all($executor)
        .await?
    };
}
/// Rows of one role are adjacent.
fn roles(rows: Vec<RoleRow>) -> Vec<Value> {
    let mut roles: Vec<(String, String, Vec<Value>)> = Vec::new();
    for (id, name, permission, label) in rows {
        if roles.last().is_none_or(|(last, ..)| *last != id) {
            roles.push((id, name, Vec::new()));
        }
        if let (Some(permission), Some((.., grants))) = (permission, roles.last_mut()) {
            grants.push(json!({"permission":{"id":permission,"name":label}}));
        }
    }
    roles
        .into_iter()
        .map(|(id, name, grants)| json!({"id":id,"name":name,"permissions":grants}))
        .collect()
}
pub(super) async fn list(State(app): State<App>) -> Result<Json<Value>> {
    let rows = database!(app.store, pool, q, { role_rows!(pool, q, "") });
    Ok(data(Value::Array(roles(rows))))
}
pub(super) async fn get_one(State(app): State<App>, Path(id): Path<String>) -> Result<Json<Value>> {
    let id = uuid(&id)?;
    let rows = database!(app.store, pool, q, { role_rows!(pool, q, &id) });
    Ok(data(roles(rows).pop().ok_or(MISSING)?))
}

pub(super) async fn create(
    State(app): State<App>,
    actor: User,
    Json(input): Json<Name>,
) -> Result<impl IntoResponse> {
    let name = role_name(&input)?;
    let key = id();
    database!(app.store, pool, q, {
        let mut tx = pool.begin().await?;
        sqlx::query(q!(
            "INSERT INTO roles(id,name) VALUES($1,$2)",
            "INSERT INTO roles(id,name) VALUES(?,?)"
        ))
        .bind(&key)
        .bind(&name)
        .execute(&mut *tx)
        .await?;
        audit!(tx, q, &actor.id, "role.created");
        tx.commit().await?;
    });
    Ok((StatusCode::CREATED, data(json!({"id":key,"name":name}))))
}

/// Finds a role and checks that the actor holds everything it grants.
macro_rules! manageable_role {
    ($tx:ident,$q:ident,$held:expr,$id:expr) => {
        sqlx::query_scalar::<_, String>($q!(
            "SELECT id FROM roles WHERE id=$1 FOR UPDATE",
            "SELECT id FROM roles WHERE id=? FOR UPDATE"
        ))
        .bind($id)
        .fetch_optional(&mut *$tx)
        .await?
        .ok_or(MISSING)?;
        privilege::within($held, &held_by_role!($tx, $q, $id))?;
    };
}
pub(super) async fn update(
    State(app): State<App>,
    actor: User,
    Path(id): Path<String>,
    Json(input): Json<Name>,
) -> Result<Json<Value>> {
    let id = uuid(&id)?;
    custom(&id)?;
    let name = role_name(&input)?;
    database!(app.store, pool, q, {
        let mut tx = pool.begin().await?;
        lock_access!(tx);
        let held = held_by_user!(tx, q, &actor.id);
        manageable_role!(tx, q, &held, &id);
        sqlx::query(q!(
            "UPDATE roles SET name=$1 WHERE id=$2",
            "UPDATE roles SET name=? WHERE id=?"
        ))
        .bind(&name)
        .bind(&id)
        .execute(&mut *tx)
        .await?;
        audit!(tx, q, &actor.id, "role.updated");
        tx.commit().await?;
    });
    changed(&app).await;
    Ok(data(json!({"id":id,"name":name})))
}

/// A role that still has users, also deleted ones, is refused by its foreign key.
pub(super) async fn remove(
    State(app): State<App>,
    actor: User,
    Path(id): Path<String>,
) -> Result<StatusCode> {
    let id = uuid(&id)?;
    custom(&id)?;
    database!(app.store, pool, q, {
        let mut tx = pool.begin().await?;
        lock_access!(tx);
        let held = held_by_user!(tx, q, &actor.id);
        manageable_role!(tx, q, &held, &id);
        sqlx::query(q!(
            "DELETE FROM roles WHERE id=$1",
            "DELETE FROM roles WHERE id=?"
        ))
        .bind(&id)
        .execute(&mut *tx)
        .await?;
        audit!(tx, q, &actor.id, "role.deleted");
        tx.commit().await?;
    });
    changed(&app).await;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Grants {
    permission_ids: Vec<String>,
}
impl Grants {
    fn checked(&self) -> Result<HashSet<String>> {
        let ids: HashSet<_> = self
            .permission_ids
            .iter()
            .map(|id| uuid(id))
            .collect::<Result<_>>()?;
        if ids.is_empty() || ids.len() != self.permission_ids.len() {
            return Err(BAD);
        }
        Ok(ids)
    }
}
/// Replaces the grants. The actor must hold what it removes and what it adds.
pub(super) async fn assign(
    State(app): State<App>,
    actor: User,
    Path(id): Path<String>,
    Json(body): Json<Grants>,
) -> Result<Json<Value>> {
    let id = uuid(&id)?;
    let wanted = body.checked()?;
    let saved = database!(app.store, pool, q, {
        let mut tx = pool.begin().await?;
        lock_access!(tx);
        let unheld = unheld!(tx);
        let held = held_by_user!(tx, q, &actor.id);
        manageable_role!(tx, q, &held, &id);
        let known: HashSet<String> = sqlx::query_scalar("SELECT id FROM permissions")
            .fetch_all(&mut *tx)
            .await?
            .into_iter()
            .collect();
        if !wanted.is_subset(&known) {
            return Err(NO_PERMISSION);
        }
        privilege::within(&held, &wanted)?;
        sqlx::query(q!(
            "DELETE FROM role_permissions WHERE role_id=$1",
            "DELETE FROM role_permissions WHERE role_id=?"
        ))
        .bind(&id)
        .execute(&mut *tx)
        .await?;
        for permission in &wanted {
            sqlx::query(q!(
                "INSERT INTO role_permissions(role_id,permission_id) VALUES($1,$2)",
                "INSERT INTO role_permissions(role_id,permission_id) VALUES(?,?)"
            ))
            .bind(&id)
            .bind(permission)
            .execute(&mut *tx)
            .await?;
        }
        still_held!(tx, unheld);
        audit!(tx, q, &actor.id, "role.permissions");
        let saved = role_rows!(&mut *tx, q, &id);
        tx.commit().await?;
        saved
    });
    changed(&app).await;
    Ok(data(roles(saved).pop().ok_or(MISSING)?))
}

async fn catalog(app: &App, filter: &str) -> Result<Vec<Value>> {
    let rows = database!(app.store, pool, q, {
        sqlx::query_as::<_, (String, String)>(q!(
            "SELECT id,name FROM permissions WHERE ($1='' OR id=$2) ORDER BY name",
            "SELECT id,name FROM permissions WHERE (?='' OR id=?) ORDER BY name"
        ))
        .bind(filter)
        .bind(filter)
        .fetch_all(pool)
        .await?
    });
    Ok(rows
        .into_iter()
        .map(|(id, name)| json!({"id":id,"name":name}))
        .collect())
}
pub(super) async fn permissions(State(app): State<App>) -> Result<Json<Value>> {
    Ok(data(Value::Array(catalog(&app, "").await?)))
}
pub(super) async fn permission(
    State(app): State<App>,
    Path(id): Path<String>,
) -> Result<Json<Value>> {
    let id = uuid(&id)?;
    Ok(data(catalog(&app, &id).await?.pop().ok_or(NO_PERMISSION)?))
}
/// Every role that manages permissions gets the new one, so it can be handed out.
pub(super) async fn create_permission(
    State(app): State<App>,
    actor: User,
    Json(input): Json<Name>,
) -> Result<impl IntoResponse> {
    let name = text(&input.name, 128)?;
    let key = id();
    database!(app.store, pool, q, {
        let mut tx = pool.begin().await?;
        lock_access!(tx);
        sqlx::query(q!(
            "INSERT INTO permissions(id,name) VALUES($1,$2)",
            "INSERT INTO permissions(id,name) VALUES(?,?)"
        ))
        .bind(&key)
        .bind(&name)
        .execute(&mut *tx)
        .await?;
        sqlx::query(q!(
            "INSERT INTO role_permissions(role_id,permission_id) SELECT g.role_id,$1 FROM role_permissions g JOIN permissions p ON p.id=g.permission_id WHERE p.name='manage_permissions'",
            "INSERT INTO role_permissions(role_id,permission_id) SELECT g.role_id,? FROM role_permissions g JOIN permissions p ON p.id=g.permission_id WHERE p.name='manage_permissions'"
        ))
        .bind(&key)
        .execute(&mut *tx)
        .await?;
        audit!(tx, q, &actor.id, "permission.created");
        tx.commit().await?;
    });
    changed(&app).await;
    Ok((StatusCode::CREATED, data(json!({"id":key,"name":name}))))
}

macro_rules! manageable_permission {
    ($tx:ident,$q:ident,$actor:expr,$id:expr) => {
        let built_in: bool = sqlx::query_scalar($q!(
            "SELECT built_in FROM permissions WHERE id=$1",
            "SELECT built_in FROM permissions WHERE id=?"
        ))
        .bind($id)
        .fetch_optional(&mut *$tx)
        .await?
        .ok_or(NO_PERMISSION)?;
        if built_in {
            return Err(SYSTEM_PERMISSION);
        }
        if !held_by_user!($tx, $q, $actor).contains($id) {
            return Err(privilege::BEYOND);
        }
    };
}
pub(super) async fn rename_permission(
    State(app): State<App>,
    actor: User,
    Path(id): Path<String>,
    Json(input): Json<Name>,
) -> Result<Json<Value>> {
    let id = uuid(&id)?;
    let name = text(&input.name, 128)?;
    database!(app.store, pool, q, {
        let mut tx = pool.begin().await?;
        lock_access!(tx);
        manageable_permission!(tx, q, &actor.id, &id);
        sqlx::query(q!(
            "UPDATE permissions SET name=$1 WHERE id=$2",
            "UPDATE permissions SET name=? WHERE id=?"
        ))
        .bind(&name)
        .bind(&id)
        .execute(&mut *tx)
        .await?;
        audit!(tx, q, &actor.id, "permission.updated");
        tx.commit().await?;
    });
    changed(&app).await;
    Ok(data(json!({"id":id,"name":name})))
}
pub(super) async fn remove_permission(
    State(app): State<App>,
    actor: User,
    Path(id): Path<String>,
) -> Result<StatusCode> {
    let id = uuid(&id)?;
    database!(app.store, pool, q, {
        let mut tx = pool.begin().await?;
        lock_access!(tx);
        manageable_permission!(tx, q, &actor.id, &id);
        sqlx::query(q!(
            "DELETE FROM permissions WHERE id=$1",
            "DELETE FROM permissions WHERE id=?"
        ))
        .bind(&id)
        .execute(&mut *tx)
        .await?;
        audit!(tx, q, &actor.id, "permission.deleted");
        tx.commit().await?;
    });
    changed(&app).await;
    Ok(StatusCode::NO_CONTENT)
}
