use super::*;
use axum::extract::{Path, Query};
use serde::Deserialize;

use identity::{ADMIN, MEMBER};
const LIST: &str = "00000000-0000-4000-8000-000000000003";
const SEND: &str = "00000000-0000-4000-8000-000000000004";

fn grants() -> Vec<(&'static str, &'static str)> {
    let mut entries = vec![(LIST, "roles.read")];
    if enabled("notifications") {
        entries.push((SEND, "notifications.send"))
    }
    entries
}
// The administrator role holds every grant without stored rows.
fn granted(role: &str, ids: &[String]) -> Vec<(&'static str, &'static str)> {
    grants()
        .into_iter()
        .filter(|(key, _)| role == ADMIN || ids.iter().any(|id| id == key))
        .collect()
}
pub(super) async fn allowed(app: &App, user: &identity::User, permission: &str) -> Result<()> {
    if user.role == "admin" {
        return Ok(());
    }
    if !enabled("rbac") {
        return Err(DENIED);
    }
    let id = grants()
        .into_iter()
        .find(|(_, name)| *name == permission)
        .ok_or(DENIED)?
        .0;
    database!(app.store, pool, q, {
        sqlx::query_scalar::<_,String>(q!(
 "SELECT p.permission_id FROM role_permissions p JOIN app_users u ON u.role_id=p.role_id WHERE u.id=$1 AND u.active AND p.permission_id=$2",
 "SELECT p.permission_id FROM role_permissions p JOIN app_users u ON u.role_id=p.role_id WHERE u.id=? AND u.active AND p.permission_id=?"
 )).bind(&user.id).bind(id).fetch_optional(pool).await?.ok_or(DENIED)?;
    });
    Ok(())
}
async fn admin(app: &App, h: &HeaderMap) -> Result<String> {
    let user = principal(app, h).await?;
    if user.role != "admin" {
        return Err(DENIED);
    }
    Ok(user.id)
}
fn key(id: &str) -> Result<()> {
    if Uuid::parse_str(id).is_ok_and(|uuid| uuid.to_string() == id) {
        Ok(())
    } else {
        Err(BAD)
    }
}
fn mutable(id: &str) -> Result<()> {
    key(id)?;
    if id == ADMIN || id == MEMBER {
        return Err(DENIED);
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Role {
    name: String,
}
impl Role {
    fn checked(&self) -> Result<String> {
        let name = self.name.trim().to_ascii_lowercase();
        if name.is_empty()
            || name.len() > 64
            || !name
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || b"-_ ".contains(&c))
            || matches!(name.as_str(), "admin" | "user")
        {
            return Err(BAD);
        }
        Ok(name)
    }
}

pub(super) async fn permissions(State(app): State<App>, h: HeaderMap) -> Result<Json<Value>> {
    admin(&app, &h).await?;
    Ok(data(json!(
        grants()
            .into_iter()
            .map(|(id, name)| json!({"id":id,"name":name}))
            .collect::<Vec<_>>()
    )))
}

async fn read(app: &App, filter: &str) -> Result<Vec<Value>> {
    let rows = database!(app.store, pool, q, {
        sqlx::query_as::<_,(String,String,Option<String>)>(q!(
 "SELECT r.id,r.name,p.permission_id FROM (SELECT id,name FROM roles WHERE ($1='' OR id=$2) ORDER BY name LIMIT 100) r LEFT JOIN role_permissions p ON r.id=p.role_id ORDER BY r.name,p.permission_id",
 "SELECT r.id,r.name,p.permission_id FROM (SELECT id,name FROM roles WHERE (?='' OR id=?) ORDER BY name LIMIT 100) r LEFT JOIN role_permissions p ON r.id=p.role_id ORDER BY r.name,p.permission_id"
 )).bind(filter).bind(filter)
 .fetch_all(pool).await?
    });
    let mut result = std::collections::BTreeMap::new();
    for (id, name, permission) in rows {
        let item = result.entry(name).or_insert_with(|| (id, Vec::new()));
        if let Some(key) = permission {
            item.1.push(key)
        }
    }
    Ok(result
        .into_iter()
        .map(|(name, (id, ids))| {
            let permissions = granted(&id, &ids)
                .into_iter()
                .map(|(_, label)| label)
                .collect::<Vec<_>>();
            json!({"id":id,"name":name,"permissions":permissions})
        })
        .collect())
}
pub(super) async fn list(State(app): State<App>, h: HeaderMap) -> Result<Json<Value>> {
    allowed(&app, &principal(&app, &h).await?, "roles.read").await?;
    Ok(data(Value::Array(read(&app, "").await?)))
}
pub(super) async fn get_one(
    State(app): State<App>,
    h: HeaderMap,
    Path(id): Path<String>,
) -> Result<Json<Value>> {
    allowed(&app, &principal(&app, &h).await?, "roles.read").await?;
    key(&id)?;
    Ok(data(read(&app, &id).await?.pop().ok_or(MISSING)?))
}
pub(super) async fn create(
    State(app): State<App>,
    h: HeaderMap,
    Json(role): Json<Role>,
) -> Result<impl IntoResponse> {
    let actor = admin(&app, &h).await?;
    let name = role.checked()?;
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
        audit!(tx, q, actor, "role.created");
        tx.commit().await?;
    });
    Ok((StatusCode::CREATED, data(json!({"id":key,"name":name}))))
}

pub(super) async fn update(
    State(app): State<App>,
    h: HeaderMap,
    Path(id): Path<String>,
    Json(role): Json<Role>,
) -> Result<Json<Value>> {
    let actor = admin(&app, &h).await?;
    mutable(&id)?;
    let name = role.checked()?;
    database!(app.store, pool, q, {
        let mut tx = pool.begin().await?;
        if sqlx::query(q!(
            "UPDATE roles SET name=$1 WHERE id=$2",
            "UPDATE roles SET name=? WHERE id=?"
        ))
        .bind(&name)
        .bind(&id)
        .execute(&mut *tx)
        .await?
        .rows_affected()
            == 0
        {
            return Err(MISSING);
        }
        audit!(tx, q, actor, "role.updated");
        tx.commit().await?;
    });
    Ok(data(json!({"id":id,"name":name})))
}

pub(super) async fn remove(
    State(app): State<App>,
    h: HeaderMap,
    Path(id): Path<String>,
) -> Result<StatusCode> {
    let actor = admin(&app, &h).await?;
    mutable(&id)?;
    database!(app.store, pool, q, {
        let mut tx = pool.begin().await?;
        if sqlx::query(q!(
            "DELETE FROM roles WHERE id=$1",
            "DELETE FROM roles WHERE id=?"
        ))
        .bind(id)
        .execute(&mut *tx)
        .await?
        .rows_affected()
            == 0
        {
            return Err(MISSING);
        }
        audit!(tx, q, actor, "role.deleted");
        tx.commit().await?;
    });
    Ok(StatusCode::NO_CONTENT)
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Grants {
    permission_ids: Vec<String>,
}

pub(super) async fn assign(
    State(app): State<App>,
    h: HeaderMap,
    Path(id): Path<String>,
    Json(body): Json<Grants>,
) -> Result<StatusCode> {
    let actor = admin(&app, &h).await?;
    mutable(&id)?;
    let perms = body.permission_ids;
    let valid = grants();
    if perms.len() > valid.len()
        || perms
            .iter()
            .any(|key| !valid.iter().any(|(id, _)| key == id))
        || perms.iter().collect::<std::collections::HashSet<_>>().len() != perms.len()
    {
        return Err(BAD);
    }
    database!(app.store, pool, q, {
        let mut tx = pool.begin().await?;
        sqlx::query_scalar::<_, String>(q!(
            "SELECT id FROM roles WHERE id=$1 FOR UPDATE",
            "SELECT id FROM roles WHERE id=? FOR UPDATE"
        ))
        .bind(&id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or(MISSING)?;
        sqlx::query(q!(
            "DELETE FROM role_permissions WHERE role_id=$1",
            "DELETE FROM role_permissions WHERE role_id=?"
        ))
        .bind(&id)
        .execute(&mut *tx)
        .await?;
        for perm in perms {
            sqlx::query(q!(
                "INSERT INTO role_permissions(role_id,permission_id) VALUES($1,$2)",
                "INSERT INTO role_permissions(role_id,permission_id) VALUES(?,?)"
            ))
            .bind(&id)
            .bind(perm)
            .execute(&mut *tx)
            .await?;
        }
        audit!(tx, q, actor, "role.permissions");
        tx.commit().await?;
    });
    Ok(StatusCode::NO_CONTENT)
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Membership {
    role_id: String,
}
pub(super) async fn membership(
    State(app): State<App>,
    h: HeaderMap,
    Path(id): Path<String>,
    Json(body): Json<Membership>,
) -> Result<StatusCode> {
    let actor = admin(&app, &h).await?;
    key(&id)?;
    key(&body.role_id)?;
    if actor == id || body.role_id == ADMIN {
        return Err(DENIED);
    }
    database!(app.store, pool, q, {
        let mut tx = pool.begin().await?;
        if sqlx::query(q!(
            "UPDATE app_users SET role_id=$1 WHERE id=$2 AND role_id<>$3",
            "UPDATE app_users SET role_id=? WHERE id=? AND role_id<>?"
        ))
        .bind(body.role_id)
        .bind(id)
        .bind(ADMIN)
        .execute(&mut *tx)
        .await?
        .rows_affected()
            == 0
        {
            return Err(MISSING);
        }
        audit!(tx, q, actor, "user.role");
        tx.commit().await?;
    });
    Ok(StatusCode::NO_CONTENT)
}

fn first() -> i64 {
    1
}
fn size() -> i64 {
    10
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Search {
    #[serde(default = "first")]
    page: i64,
    #[serde(default = "size")]
    limit: i64,
    #[serde(default)]
    search: String,
}
async fn accounts(
    app: &App,
    filter: &str,
    search: &str,
    limit: i64,
    offset: i64,
) -> Result<Vec<Value>> {
    let rows = database!(app.store, pool, q, {
        sqlx::query_as::<_,(String,String,String,String,Option<String>)>(q!(
            "SELECT u.id,u.email,r.id,r.name,p.permission_id FROM (SELECT id,email,role_id FROM app_users WHERE active AND ($1='' OR id=$2) AND strpos(email,$3)>0 ORDER BY email LIMIT $4 OFFSET $5) u JOIN roles r ON r.id=u.role_id LEFT JOIN role_permissions p ON p.role_id=r.id ORDER BY u.email,p.permission_id",
            "SELECT u.id,u.email,r.id,r.name,p.permission_id FROM (SELECT id,email,role_id FROM app_users WHERE active AND (?='' OR id=?) AND LOCATE(?,email)>0 ORDER BY email LIMIT ? OFFSET ?) u JOIN roles r ON r.id=u.role_id LEFT JOIN role_permissions p ON p.role_id=r.id ORDER BY u.email,p.permission_id"
        )).bind(filter).bind(filter).bind(search).bind(limit).bind(offset)
        .fetch_all(pool).await?
    });
    let mut result = std::collections::BTreeMap::new();
    for (id, email, role, name, permission) in rows {
        let item = result
            .entry(email)
            .or_insert_with(|| (id, role, name, Vec::new()));
        item.3.extend(permission);
    }
    Ok(result
        .into_iter()
        .map(|(email, (id, role, name, ids))| {
            let permissions = granted(&role, &ids)
                .into_iter()
                .map(|(id, name)| json!({"id":id,"name":name}))
                .collect::<Vec<_>>();
            json!({"id":id,"email":email,"roleId":role,
                "role":{"id":role,"name":name,"permissions":permissions}})
        })
        .collect())
}
pub(super) async fn users(
    State(app): State<App>,
    h: HeaderMap,
    Query(query): Query<Search>,
) -> Result<Json<Value>> {
    admin(&app, &h).await?;
    let Search { page, limit, .. } = query;
    let search = query.search.trim().to_ascii_lowercase();
    if page < 1 || !(1..=100).contains(&limit) || search.len() > 254 || search.contains('\0') {
        return Err(BAD);
    }
    let offset = (page - 1).checked_mul(limit).ok_or(BAD)?;
    let total = database!(app.store, pool, q, {
        sqlx::query_scalar::<_, i64>(q!(
            "SELECT COUNT(*) FROM app_users WHERE active AND strpos(email,$1)>0",
            "SELECT COUNT(*) FROM app_users WHERE active AND LOCATE(?,email)>0"
        ))
        .bind(&search)
        .fetch_one(pool)
        .await?
    });
    let items = accounts(&app, "", &search, limit, offset).await?;
    let pages = (total + limit - 1) / limit;
    Ok(Json(json!({"success":true,"data":items,"meta":{
        "page":page,"limit":limit,"totalItems":total,"totalPages":pages,
        "hasNextPage":page<pages,"hasPrevPage":page>1}})))
}
pub(super) async fn user(
    State(app): State<App>,
    h: HeaderMap,
    Path(id): Path<String>,
) -> Result<Json<Value>> {
    admin(&app, &h).await?;
    key(&id)?;
    Ok(data(
        accounts(&app, &id, "", 1, 0).await?.pop().ok_or(MISSING)?,
    ))
}
