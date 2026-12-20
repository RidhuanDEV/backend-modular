use super::*;
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD as B64};
use jsonwebtoken::{Algorithm, DecodingKey, EncodingKey, Header, Validation, decode, encode};
use ring::{
    digest, pbkdf2,
    rand::{SecureRandom, SystemRandom},
};
use serde::{Deserialize, Serialize};
use std::num::NonZeroU32;

pub(super) const ADMIN: &str = "00000000-0000-4000-8000-000000000001";
pub(super) const MEMBER: &str = "00000000-0000-4000-8000-000000000002";
/// The same answer for an unknown address, so accounts cannot be guessed.
const WRONG: Failure = Failure(StatusCode::UNAUTHORIZED, "Invalid email or password");

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Credentials {
    email: String,
    password: String,
}
/// Trimmed and lowercased, as it is stored.
pub(super) fn email(raw: &str) -> Result<String> {
    let email = raw.trim().to_ascii_lowercase();
    if email.len() > 255
        || !email.is_ascii()
        || email
            .bytes()
            .any(|b| b.is_ascii_control() || b.is_ascii_whitespace())
        || !email_address::EmailAddress::is_valid(&email)
        || email.contains(['<', '>'])
    {
        return Err(BAD);
    }
    Ok(email)
}
/// The same limits as the other backends. Forms repeat them.
pub(super) fn check_new_password(password: &str) -> Result<()> {
    if password.chars().count() < 6 || password.len() > 72 {
        return Err(BAD);
    }
    Ok(())
}
impl Credentials {
    /// Older accounts may hold a password of up to 128 bytes.
    fn checked(self) -> Result<Self> {
        if !(1..=128).contains(&self.password.len()) {
            return Err(BAD);
        }
        let email = email(&self.email)?;
        Ok(Self { email, ..self })
    }
    fn checked_new(self) -> Result<Self> {
        check_new_password(&self.password)?;
        self.checked()
    }
}
fn random() -> Result<String> {
    let mut bytes = [0; 32];
    SystemRandom::new().fill(&mut bytes).map_err(|_| BUSY)?;
    Ok(B64.encode(bytes))
}
fn hash(raw: &str) -> String {
    B64.encode(digest::digest(&digest::SHA256, raw.as_bytes()))
}

pub(super) async fn password(
    hashes: Arc<Semaphore>,
    plain: String,
    known: Option<String>,
) -> Result<String> {
    let permit = hashes.try_acquire_owned().map_err(|_| CROWDED)?;
    tokio::task::spawn_blocking(move || {
        let _permit = permit;
        let cost = NonZeroU32::new(600_000).ok_or(BUSY)?;
        let alg = pbkdf2::PBKDF2_HMAC_SHA256;
        if let Some(encoded) = known {
            let (salt, stored) = encoded.split_once('.').ok_or(UNAUTHORIZED)?;
            let bytes = B64.decode(stored).map_err(|_| UNAUTHORIZED)?;
            if bytes.len() != 32 {
                return Err(UNAUTHORIZED);
            }
            pbkdf2::verify(alg, cost, salt.as_bytes(), plain.as_bytes(), &bytes)
                .map_err(|_| UNAUTHORIZED)?;
            return Ok(encoded);
        }
        let salt = random()?;
        let mut output = [0; 32];
        pbkdf2::derive(alg, cost, salt.as_bytes(), plain.as_bytes(), &mut output);
        Ok(format!("{}.{}", salt, B64.encode(output)))
    })
    .await
    .map_err(|_| BUSY)?
}

async fn create(
    store: &Store,
    hashes: Arc<Semaphore>,
    input: Credentials,
    role: &str,
) -> Result<String> {
    let encoded = password(hashes, input.password, None).await?;
    let uid = id();
    database!(store, pool, q, {
        let mut tx = pool.begin().await?;
        sqlx::query(q!(
            "INSERT INTO app_users(id,email,password_hash,role_id,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6)",
            "INSERT INTO app_users(id,email,password_hash,role_id,created_at,updated_at) VALUES(?,?,?,?,?,?)"
        ))
        .bind(&uid)
        .bind(input.email)
        .bind(encoded)
        .bind(role)
        .bind(now())
        .bind(now())
        .execute(&mut *tx)
        .await?;
        audit!(tx, q, &uid, "account.created");
        tx.commit().await?;
    });
    Ok(uid)
}
pub(super) async fn seed(store: &Store) -> Result<()> {
    let input = Credentials {
        email: env::var("ADMIN_EMAIL").map_err(|_| BAD)?,
        password: env::var("ADMIN_PASSWORD").map_err(|_| BAD)?,
    }
    .checked_new()?;
    let email = input.email.clone();
    if input.password.len() < 20
        || ["password", "changeme", "example", "placeholder", "admin123"]
            .iter()
            .any(|s| input.password.to_lowercase().contains(s))
    {
        return Err(BAD);
    }
    match create(store, Arc::new(Semaphore::new(1)), input, ADMIN).await {
        Ok(_) => Ok(()),
        Err(Failure(StatusCode::CONFLICT, _)) => {
            let role = database!(store, pool, q, {
                sqlx::query_scalar::<_, String>(q!(
                    "SELECT role_id FROM app_users WHERE email=$1",
                    "SELECT role_id FROM app_users WHERE email=?"
                ))
                .bind(email)
                .fetch_one(pool)
                .await?
            });
            if role == ADMIN { Ok(()) } else { Err(DENIED) }
        }
        Err(e) => Err(e),
    }
}
pub(super) async fn register(
    State(app): State<App>,
    Json(input): Json<Credentials>,
) -> Result<impl IntoResponse> {
    let input = input.checked_new()?;
    let email = input.email.clone();
    let id = create(&app.store, app.hashes.clone(), input, MEMBER).await?;
    Ok((
        StatusCode::CREATED,
        data(json!({"id":id,"email":email,"roleId":MEMBER})),
    ))
}

#[derive(Serialize, Deserialize)]
struct Claims {
    sub: String,
    sid: String,
    token_use: String,
    iss: String,
    aud: String,
    exp: i64,
}
/// Signature first, then the session, user and role.
pub(super) async fn principal(app: &App, h: &HeaderMap, live: bool) -> Result<User> {
    let token = h
        .get("authorization")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.strip_prefix("Bearer "))
        .ok_or(UNAUTHORIZED)?;
    let mut validation = Validation::new(Algorithm::HS256);
    validation.leeway = 0;
    validation.set_audience(&["backend-api"]);
    validation.set_issuer(&["modular-rust"]);
    let c = decode::<Claims>(
        token,
        &DecodingKey::from_secret(app.secret.as_bytes()).map_err(|_| BUSY)?,
        &validation,
    )
    .map_err(|_| UNAUTHORIZED)?
    .claims;
    if c.token_use != "access" || c.exp <= now() {
        return Err(UNAUTHORIZED);
    }
    let (email, role_id, role) = access::cached(
        app,
        &format!("session:{}:{}", c.sub, c.sid),
        &[&c.sub, access::ROLES],
        live,
        session(app, &c.sub, &c.sid),
    )
    .await?;
    Ok(User {
        id: c.sub,
        role,
        email,
        role_id,
    })
}
async fn session(app: &App, uid: &str, family: &str) -> Result<(String, String, String)> {
    let row = database!(app.store, pool, q, {
        sqlx::query_as(q!(
            "SELECT u.email,r.id,r.name FROM app_users u JOIN roles r ON u.role_id=r.id JOIN refresh_sessions s ON u.id=s.user_id WHERE u.id=$1 AND s.family=$2 AND u.active AND s.revoked=0 AND s.consumed=0 AND s.idle_until>$3 LIMIT 1",
            "SELECT u.email,r.id,r.name FROM app_users u JOIN roles r ON u.role_id=r.id JOIN refresh_sessions s ON u.id=s.user_id WHERE u.id=? AND s.family=? AND u.active AND s.revoked=0 AND s.consumed=0 AND s.idle_until>? LIMIT 1"
        ))
        .bind(uid)
        .bind(family)
        .bind(now())
        .fetch_optional(pool)
        .await?
    });
    row.ok_or(UNAUTHORIZED)
}
pub(super) async fn me(State(app): State<App>, user: User) -> Result<Json<Value>> {
    let _ = &app;
    let body = json!({"id":user.id,"email":user.email,"roleId":user.role_id,"role":user.role});
    // @feature:rbac:start
    let mut body = body;
    if enabled("rbac") {
        body["permissions"] = json!(roles::names(&app, &user.role_id).await?);
    }
    // @feature:rbac:end
    Ok(data(body))
}
fn cookie_mode(h: &HeaderMap) -> bool {
    h.get("x-requested-with")
        .is_some_and(|v| v == "XMLHttpRequest")
}
fn with_cookie(mut response: Response, value: &str, age: i64) -> Result<Response> {
    let text = format!(
        "refresh={value}; Path=/api/auth; HttpOnly; Secure; SameSite=Strict; Max-Age={age}"
    );
    response
        .headers_mut()
        .insert("set-cookie", text.parse().map_err(|_| BUSY)?);
    Ok(response)
}
fn issue(
    app: &App,
    uid: String,
    family: String,
    raw: &str,
    cookie: bool,
    until: i64,
) -> Result<Response> {
    let claims = Claims {
        sub: uid,
        sid: family,
        token_use: "access".into(),
        iss: "modular-rust".into(),
        aud: "backend-api".into(),
        exp: (now() + 900).min(until),
    };
    let token = encode(
        &Header::new(Algorithm::HS256),
        &claims,
        &EncodingKey::from_secret(app.secret.as_bytes()).map_err(|_| BUSY)?,
    )
    .map_err(|_| BUSY)?;
    if cookie {
        with_cookie(
            data(json!({"token":token})).into_response(),
            raw,
            until - now(),
        )
    } else {
        Ok(data(json!({"token":token,"refreshToken":raw})).into_response())
    }
}
macro_rules! insert_session {
 ($tx:ident,$q:ident,$uid:ident,$family:ident,$raw:ident,$until:ident,$absolute:ident)=>{
 sqlx::query($q!("INSERT INTO refresh_sessions(digest,user_id,family,idle_until,absolute_until) VALUES($1,$2,$3,$4,$5)","INSERT INTO refresh_sessions(digest,user_id,family,idle_until,absolute_until) VALUES(?,?,?,?,?)"))
 .bind(hash(&$raw)).bind(&$uid).bind(&$family).bind($until).bind($absolute).execute(&mut *$tx).await?;
 }
}
pub(super) async fn login(
    State(app): State<App>,
    h: HeaderMap,
    Json(input): Json<Credentials>,
) -> Result<Response> {
    let input = input.checked()?;
    let record = database!(app.store, pool, q, {
        sqlx::query_as::<_, (String, String)>(q!(
            "SELECT id,password_hash FROM app_users WHERE email=$1 AND active",
            "SELECT id,password_hash FROM app_users WHERE email=? AND active"
        ))
        .bind(input.email)
        .fetch_optional(pool)
        .await?
    });
    let (uid, known) =
        record.unwrap_or_else(|| (String::new(), format!("dummy.{}", B64.encode([0; 32]))));
    let matched = password(app.hashes.clone(), input.password, Some(known)).await;
    if uid.is_empty() || matches!(matched, Err(Failure(StatusCode::UNAUTHORIZED, _))) {
        return Err(WRONG);
    }
    matched?;
    let raw = random()?;
    let family = id();
    let absolute = now() + app.absolute;
    let until = (now() + app.idle).min(absolute);
    database!(app.store, pool, q, {
        let mut tx = pool.begin().await?;
        insert_session!(tx, q, uid, family, raw, until, absolute);
        audit!(tx, q, &uid, "login");
        tx.commit().await?;
    });
    issue(&app, uid, family, &raw, cookie_mode(&h), until)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct Refresh {
    #[serde(default, deserialize_with = "present")]
    refresh_token: Option<String>,
}
async fn rotate(app: App, h: HeaderMap, body: Refresh, logout: bool) -> Result<Response> {
    let cookie = h
        .get("cookie")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.split(';').find_map(|v| v.trim().strip_prefix("refresh=")));
    if cookie.is_some() && (!cookie_mode(&h) || body.refresh_token.is_some()) {
        return Err(DENIED);
    }
    let raw = cookie
        .or(body.refresh_token.as_deref())
        .ok_or(UNAUTHORIZED)?;
    let digest = hash(raw);
    database!(app.store, pool, q, {
        let mut tx = pool.begin().await?;
        let owner = sqlx::query_scalar::<_, String>(q!(
            "SELECT user_id FROM refresh_sessions WHERE digest=$1",
            "SELECT user_id FROM refresh_sessions WHERE digest=?"
        ))
        .bind(&digest)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or(UNAUTHORIZED)?;
        let active = sqlx::query_scalar::<_, i32>(q!(
            "SELECT CASE WHEN active THEN 1 ELSE 0 END FROM app_users WHERE id=$1 FOR UPDATE",
            "SELECT CASE WHEN active THEN 1 ELSE 0 END FROM app_users WHERE id=? FOR UPDATE"
        ))
        .bind(&owner)
        .fetch_one(&mut *tx)
        .await?;
        let (uid,family,idle,absolute,used,revoked)=sqlx::query_as::<_,(String,String,i64,i64,i64,i64)>(q!("SELECT user_id,family,idle_until,absolute_until,consumed,revoked FROM refresh_sessions WHERE digest=$1 FOR UPDATE","SELECT user_id,family,idle_until,absolute_until,consumed,revoked FROM refresh_sessions WHERE digest=? FOR UPDATE")).bind(&digest).fetch_optional(&mut *tx).await?.ok_or(UNAUTHORIZED)?;
        if revoked != 0 || uid != owner {
            return Err(UNAUTHORIZED);
        }
        if logout || used != 0 || idle <= now() || absolute <= now() {
            sqlx::query(q!(
                "UPDATE refresh_sessions SET revoked=1 WHERE family=$1",
                "UPDATE refresh_sessions SET revoked=1 WHERE family=?"
            ))
            .bind(&family)
            .execute(&mut *tx)
            .await?;
            audit!(tx, q, &uid, "family.revoked");
            tx.commit().await?;
            // @feature:redis:start
            if let Some(cache) = &app.cache {
                cache.clear(&uid).await;
            }
            // @feature:redis:end
            return if logout {
                with_cookie(StatusCode::NO_CONTENT.into_response(), "", 0)
            } else {
                Err(UNAUTHORIZED)
            };
        }
        if active == 0 {
            return Err(UNAUTHORIZED);
        }
        sqlx::query(q!(
            "UPDATE refresh_sessions SET consumed=1 WHERE digest=$1",
            "UPDATE refresh_sessions SET consumed=1 WHERE digest=?"
        ))
        .bind(digest)
        .execute(&mut *tx)
        .await?;
        let fresh = random()?;
        let until = (now() + app.idle).min(absolute);
        insert_session!(tx, q, uid, family, fresh, until, absolute);
        audit!(tx, q, &uid, "session.rotated");
        tx.commit().await?;
        issue(&app, uid, family, &fresh, cookie.is_some(), until)
    })
}
pub(super) async fn refresh(
    State(app): State<App>,
    h: HeaderMap,
    Json(body): Json<Refresh>,
) -> Result<Response> {
    rotate(app, h, body, false).await
}
pub(super) async fn logout(
    State(app): State<App>,
    h: HeaderMap,
    Json(body): Json<Refresh>,
) -> Result<Response> {
    rotate(app, h, body, true).await
}
