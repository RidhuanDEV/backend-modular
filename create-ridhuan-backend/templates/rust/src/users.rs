use super::*;
use axum::extract::{Path, Query};
use serde::Deserialize;

const SELF: Failure = Failure(StatusCode::FORBIDDEN, "You cannot delete your own account");
const NO_ROLE: Failure = Failure(StatusCode::NOT_FOUND, "Role not found");

type Row = (
    String,
    String,
    String,
    String,
    String,
    String,
    Option<String>,
    Option<String>,
);
// `place` keeps the page in order after the join adds one row per permission.
macro_rules! user_rows {
    ($executor:expr,$q:ident,$order:expr,$filter:expr,$search:expr,$limit:expr,$offset:expr) => {
        sqlx::query_as::<_, Row>(sqlx::AssertSqlSafe(
            $q!(
                concat!(
                    "SELECT u.id,u.email,",
                    pg_time!("u.created_at"),
                    ",",
                    pg_time!("u.updated_at"),
                    ",r.id,r.name,p.id,p.name FROM (SELECT id,email,role_id,created_at,updated_at,ROW_NUMBER() OVER (ORDER BY {order}) AS place FROM app_users WHERE active AND ($1='' OR id=$2) AND strpos(email,$3)>0 ORDER BY place LIMIT $4 OFFSET $5) u JOIN roles r ON r.id=u.role_id LEFT JOIN role_permissions g ON g.role_id=r.id LEFT JOIN permissions p ON p.id=g.permission_id ORDER BY u.place,p.name"
                ),
                concat!(
                    "SELECT u.id,u.email,",
                    my_time!("u.created_at"),
                    ",",
                    my_time!("u.updated_at"),
                    ",r.id,r.name,p.id,p.name FROM (SELECT id,email,role_id,created_at,updated_at,ROW_NUMBER() OVER (ORDER BY {order}) AS place FROM app_users WHERE active AND (?='' OR id=?) AND LOCATE(?,email)>0 ORDER BY place LIMIT ? OFFSET ?) u JOIN roles r ON r.id=u.role_id LEFT JOIN role_permissions g ON g.role_id=r.id LEFT JOIN permissions p ON p.id=g.permission_id ORDER BY u.place,p.name"
                )
            )
            .replace("{order}", $order),
        ))
        .bind($filter)
        .bind($filter)
        .bind($search)
        .bind($limit)
        .bind($offset)
        .fetch_all($executor)
        .await?
    };
}
macro_rules! one_user {
    ($executor:expr,$q:ident,$id:expr) => {
        user_rows!($executor, $q, "id", $id, "", 1_i64, 0_i64)
    };
}
/// Rows of one user are adjacent.
fn users(rows: Vec<Row>) -> Vec<Value> {
    let mut users: Vec<(Value, Value, Vec<Value>)> = Vec::new();
    for (id, email, created, updated, role, name, permission, label) in rows {
        if users.last().is_none_or(|(user, ..)| user["id"] != id) {
            let user = json!({"id":id,"email":email,"roleId":role,
                "createdAt":created,"updatedAt":updated});
            users.push((user, json!({"id":role,"name":name}), Vec::new()));
        }
        if let (Some(permission), Some((.., grants))) = (permission, users.last_mut()) {
            grants.push(json!({"id":permission,"name":label}));
        }
    }
    users
        .into_iter()
        .map(|(mut user, mut role, grants)| {
            role["permissions"] = Value::Array(grants);
            user["role"] = role;
            user
        })
        .collect()
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
enum Sort {
    Email,
    CreatedAt,
    UpdatedAt,
}
#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Order {
    Asc,
    Desc,
}
/// Column names cannot be bound, so each choice maps to fixed SQL.
fn ordering(sort: Sort, order: Order) -> &'static str {
    match (sort, order) {
        (Sort::Email, Order::Asc) => "email,id",
        (Sort::Email, Order::Desc) => "email DESC,id DESC",
        (Sort::CreatedAt, Order::Asc) => "created_at,id",
        (Sort::CreatedAt, Order::Desc) => "created_at DESC,id DESC",
        (Sort::UpdatedAt, Order::Asc) => "updated_at,id",
        (Sort::UpdatedAt, Order::Desc) => "updated_at DESC,id DESC",
    }
}
fn first() -> i64 {
    1
}
fn size() -> i64 {
    10
}
fn by_creation() -> Sort {
    Sort::CreatedAt
}
fn ascending() -> Order {
    Order::Asc
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct Search {
    #[serde(default = "first")]
    page: i64,
    #[serde(default = "size")]
    limit: i64,
    #[serde(default)]
    search: String,
    #[serde(default = "by_creation")]
    sort_by: Sort,
    #[serde(default = "ascending")]
    order_by: Order,
    #[serde(default)]
    fields: String,
}
/// `?fields=` keeps a subset of these. An unknown name is refused.
fn selected(fields: &str) -> Result<Vec<&'static str>> {
    fields
        .split(',')
        .map(str::trim)
        .filter(|name| !name.is_empty())
        .map(|name| {
            ["id", "email", "roleId"]
                .into_iter()
                .find(|allowed| *allowed == name)
                .ok_or(BAD)
        })
        .collect()
}
pub(super) async fn list(
    State(app): State<App>,
    Query(query): Query<Search>,
) -> Result<Json<Value>> {
    let Search { page, limit, .. } = query;
    let search = query.search.trim().to_lowercase();
    if page < 1
        || !(1..=100).contains(&limit)
        || search.chars().count() > 255
        || search.contains('\0')
    {
        return Err(BAD);
    }
    let fields = selected(&query.fields)?;
    let offset = (page - 1).checked_mul(limit).ok_or(BAD)?;
    let order = ordering(query.sort_by, query.order_by);
    let (total, rows) = database!(app.store, pool, q, {
        let total = sqlx::query_scalar::<_, i64>(q!(
            "SELECT COUNT(*) FROM app_users WHERE active AND strpos(email,$1)>0",
            "SELECT COUNT(*) FROM app_users WHERE active AND LOCATE(?,email)>0"
        ))
        .bind(&search)
        .fetch_one(pool)
        .await?;
        let rows = user_rows!(pool, q, order, "", &search, limit, offset);
        (total, rows)
    });
    let mut items = users(rows);
    if !fields.is_empty() {
        for item in items.iter_mut().filter_map(Value::as_object_mut) {
            item.retain(|key, _| fields.contains(&key.as_str()));
        }
    }
    let pages = (total + limit - 1) / limit;
    Ok(Json(json!({"success":true,"data":items,"meta":{
        "page":page,"limit":limit,"totalItems":total,"totalPages":pages,
        "hasNextPage":page<pages,"hasPrevPage":page>1}})))
}
pub(super) async fn get_one(State(app): State<App>, Path(id): Path<String>) -> Result<Json<Value>> {
    let id = uuid(&id)?;
    let rows = database!(app.store, pool, q, { one_user!(pool, q, &id) });
    Ok(data(users(rows).pop().ok_or(MISSING)?))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct NewUser {
    email: String,
    password: String,
    role_id: String,
}
pub(super) async fn create(
    State(app): State<App>,
    actor: User,
    Json(input): Json<NewUser>,
) -> Result<impl IntoResponse> {
    let email = identity::email(&input.email)?;
    let role = uuid(&input.role_id)?;
    identity::check_new_password(&input.password)?;
    let encoded = identity::password(app.hashes.clone(), input.password, None).await?;
    let key = id();
    let saved = database!(app.store, pool, q, {
        let mut tx = pool.begin().await?;
        lock_access!(tx);
        let held = held_by_user!(tx, q, &actor.id);
        privilege::within(&held, &held_by_role!(tx, q, &role))?;
        // Selecting from roles makes an unknown role insert nothing.
        let inserted = sqlx::query(q!(
            "INSERT INTO app_users(id,email,password_hash,role_id,created_at,updated_at) SELECT $1,$2,$3,id,$4,$5 FROM roles WHERE id=$6",
            "INSERT INTO app_users(id,email,password_hash,role_id,created_at,updated_at) SELECT ?,?,?,id,?,? FROM roles WHERE id=?"
        ))
        .bind(&key)
        .bind(&email)
        .bind(encoded)
        .bind(now())
        .bind(now())
        .bind(&role)
        .execute(&mut *tx)
        .await?;
        if inserted.rows_affected() == 0 {
            return Err(NO_ROLE);
        }
        audit!(tx, q, &actor.id, "user.created");
        let saved = one_user!(&mut *tx, q, &key);
        tx.commit().await?;
        saved
    });
    let user = users(saved).pop().ok_or(MISSING)?;
    Ok((StatusCode::CREATED, data(user)))
}

macro_rules! locked_user {
    ($tx:ident,$q:ident,$id:expr) => {
        sqlx::query_as::<_, (String, String)>($q!(
            "SELECT email,role_id FROM app_users WHERE id=$1 AND active FOR UPDATE",
            "SELECT email,role_id FROM app_users WHERE id=? AND active FOR UPDATE"
        ))
        .bind($id)
        .fetch_optional(&mut *$tx)
        .await?
        .ok_or(MISSING)?
    };
}
/// The user signs in again, so a session never outlives the role it started with.
macro_rules! end_sessions {
    ($tx:ident,$q:ident,$id:expr) => {
        sqlx::query($q!(
            "UPDATE refresh_sessions SET revoked=1 WHERE user_id=$1",
            "UPDATE refresh_sessions SET revoked=1 WHERE user_id=?"
        ))
        .bind($id)
        .execute(&mut *$tx)
        .await?
    };
}
/// Call after the commit.
async fn changed(app: &App, id: &str) {
    let _ = (app, id);
    // @feature:redis:start
    if let Some(cache) = &app.cache {
        cache.clear(id).await;
    }
    // @feature:redis:end
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Changes {
    #[serde(default, deserialize_with = "present")]
    email: Option<String>,
    #[serde(default, deserialize_with = "present")]
    role_id: Option<String>,
}
pub(super) async fn update(
    State(app): State<App>,
    actor: User,
    Path(id): Path<String>,
    Json(input): Json<Changes>,
) -> Result<Json<Value>> {
    let id = uuid(&id)?;
    let email = input.email.as_deref().map(identity::email).transpose()?;
    let role = input.role_id.as_deref().map(uuid).transpose()?;
    let saved = database!(app.store, pool, q, {
        let mut tx = pool.begin().await?;
        lock_access!(tx);
        let unheld = unheld!(tx);
        let (old_email, old_role) = locked_user!(tx, q, &id);
        let held = held_by_user!(tx, q, &actor.id);
        privilege::within(&held, &held_by_role!(tx, q, &old_role))?;
        let moved = role.as_ref().is_some_and(|role| *role != old_role);
        let role = role.unwrap_or(old_role);
        if moved {
            let known = sqlx::query_scalar::<_, String>(q!(
                "SELECT id FROM roles WHERE id=$1",
                "SELECT id FROM roles WHERE id=?"
            ))
            .bind(&role)
            .fetch_optional(&mut *tx)
            .await?;
            known.ok_or(NO_ROLE)?;
            privilege::within(&held, &held_by_role!(tx, q, &role))?;
        }
        sqlx::query(q!(
            "UPDATE app_users SET email=$1,role_id=$2,updated_at=$3 WHERE id=$4",
            "UPDATE app_users SET email=?,role_id=?,updated_at=? WHERE id=?"
        ))
        .bind(email.unwrap_or(old_email))
        .bind(&role)
        .bind(now())
        .bind(&id)
        .execute(&mut *tx)
        .await?;
        if moved {
            still_held!(tx, unheld);
            end_sessions!(tx, q, &id);
        }
        audit!(tx, q, &actor.id, "user.updated");
        let saved = one_user!(&mut *tx, q, &id);
        tx.commit().await?;
        saved
    });
    changed(&app, &id).await;
    Ok(data(users(saved).pop().ok_or(MISSING)?))
}

/// Keeps the row, because notifications, uploads and the audit log refer to it.
pub(super) async fn remove(
    State(app): State<App>,
    actor: User,
    Path(id): Path<String>,
) -> Result<StatusCode> {
    let id = uuid(&id)?;
    if id == actor.id {
        return Err(SELF);
    }
    database!(app.store, pool, q, {
        let mut tx = pool.begin().await?;
        lock_access!(tx);
        let unheld = unheld!(tx);
        let (_, role) = locked_user!(tx, q, &id);
        let held = held_by_user!(tx, q, &actor.id);
        privilege::within(&held, &held_by_role!(tx, q, &role))?;
        sqlx::query(q!(
            "UPDATE app_users SET active=FALSE,updated_at=$1 WHERE id=$2",
            "UPDATE app_users SET active=FALSE,updated_at=? WHERE id=?"
        ))
        .bind(now())
        .bind(&id)
        .execute(&mut *tx)
        .await?;
        still_held!(tx, unheld);
        end_sessions!(tx, q, &id);
        audit!(tx, q, &actor.id, "user.deleted");
        tx.commit().await?;
    });
    changed(&app, &id).await;
    Ok(StatusCode::NO_CONTENT)
}
