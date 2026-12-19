use super::*;
use axum::extract::Path;
use axum::response::sse::{Event, KeepAlive, Sse};
use tokio_stream::wrappers::ReceiverStream;

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Message {
    recipient_id: String,
    title: String,
    body: String,
    #[serde(default)]
    send_email: bool,
}

type Row = (String, String, String, String, Option<String>, String);
macro_rules! rows {
    ($executor:expr,$q:ident,$uid:expr,$filter:expr) => {
        sqlx::query_as::<_, Row>($q!(
            "SELECT id,title,body,email_status,to_char(to_timestamp(read_at) AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"'),to_char(to_timestamp(created_at) AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') FROM notifications WHERE recipient=$1 AND ($2='' OR id=$3) ORDER BY created_at DESC,id DESC LIMIT 100",
            "SELECT id,title,body,email_status,DATE_FORMAT('1970-01-01' + INTERVAL read_at SECOND,'%Y-%m-%dT%H:%i:%sZ'),DATE_FORMAT('1970-01-01' + INTERVAL created_at SECOND,'%Y-%m-%dT%H:%i:%sZ') FROM notifications WHERE recipient=? AND (?='' OR id=?) ORDER BY created_at DESC,id DESC LIMIT 100"
        )).bind($uid).bind($filter).bind($filter).fetch_all($executor).await?
    };
}
fn item(uid: &str, (id, title, body, status, read, created): Row) -> Value {
    json!({"id":id,"recipientId":uid,"title":title,"body":body,
        "emailStatus":status,"readAt":read,"createdAt":created})
}

pub(super) async fn create(
    State(app): State<App>,
    headers: HeaderMap,
    Json(m): Json<Message>,
) -> Result<impl IntoResponse> {
    let user = principal(&app, &headers).await?;
    // @feature:rbac:start
    roles::allowed(&app, &user, "notifications.send").await?;
    // @feature:rbac:end
    if !enabled("rbac") && user.role != "admin" {
        return Err(DENIED);
    }
    if Uuid::parse_str(&m.recipient_id).is_err()
        || m.title.trim().is_empty()
        || m.title.len() > 140
        || m.title.chars().any(char::is_control)
        || m.body.trim().is_empty()
        || m.body.len() > 2048
        || m.body.contains('\0')
        || (m.send_email && !enabled("email-worker"))
    {
        return Err(BAD);
    }
    let key = id();
    let saved = database!(app.store, pool, q, {
        let mut tx = pool.begin().await?;
        let inserted=sqlx::query(q!("INSERT INTO notifications(id,recipient,title,body,email_status,created_at) SELECT $1,id,$2,$3,$4,$5 FROM app_users WHERE id=$6 AND active=TRUE","INSERT INTO notifications(id,recipient,title,body,email_status,created_at) SELECT ?,id,?,?,?,? FROM app_users WHERE id=? AND active=TRUE"))
 .bind(&key).bind(m.title).bind(m.body).bind(if m.send_email{"PENDING"}else{"DISABLED"}).bind(now()).bind(&m.recipient_id).execute(&mut *tx).await?;
        if inserted.rows_affected() == 0 {
            return Err(MISSING);
        }
        // @feature:email-worker:start
        if m.send_email {
            sqlx::query(q!(
                "INSERT INTO email_jobs(id,due) VALUES($1,$2)",
                "INSERT INTO email_jobs(id,due) VALUES(?,?)"
            ))
            .bind(&key)
            .bind(now())
            .execute(&mut *tx)
            .await?;
        }
        // @feature:email-worker:end
        audit!(tx, q, user.id, "notification.create");
        // Read before the commit. A failure after it would make clients retry and send twice.
        let saved = rows!(&mut *tx, q, &m.recipient_id, &key)
            .pop()
            .ok_or(MISSING)?;
        tx.commit().await?;
        saved
    });
    Ok((StatusCode::CREATED, data(item(&m.recipient_id, saved))))
}

async fn inbox(app: &App, uid: &str, filter: &str) -> Result<Vec<Value>> {
    let rows = database!(app.store, pool, q, { rows!(pool, q, uid, filter) });
    Ok(rows.into_iter().map(|row| item(uid, row)).collect())
}
pub(super) async fn list(State(app): State<App>, headers: HeaderMap) -> Result<Json<Value>> {
    let user = principal(&app, &headers).await?;
    Ok(data(Value::Array(inbox(&app, &user.id, "").await?)))
}
// Repeating the request keeps the first read time. Another owner's id looks missing.
pub(super) async fn read(
    State(app): State<App>,
    headers: HeaderMap,
    Path(key): Path<String>,
) -> Result<Json<Value>> {
    let user = principal(&app, &headers).await?;
    if Uuid::parse_str(&key).is_err() {
        return Err(BAD);
    }
    database!(app.store, pool, q, {
        let mut tx = pool.begin().await?;
        let changed = sqlx::query(q!(
            "UPDATE notifications SET read_at=$1 WHERE id=$2 AND recipient=$3 AND read_at IS NULL",
            "UPDATE notifications SET read_at=? WHERE id=? AND recipient=? AND read_at IS NULL"
        ))
        .bind(now())
        .bind(&key)
        .bind(&user.id)
        .execute(&mut *tx)
        .await?;
        if changed.rows_affected() == 1 {
            audit!(tx, q, &user.id, "notification.read");
        }
        tx.commit().await?;
    });
    let item = inbox(&app, &user.id, &key).await?.pop();
    Ok(data(item.ok_or(MISSING)?))
}
struct Slot(App, String);
impl Drop for Slot {
    fn drop(&mut self) {
        if let Ok(mut users) = self.0.users.lock()
            && let Some(n) = users.get_mut(&self.1)
        {
            *n -= 1;
            if *n == 0 {
                users.remove(&self.1);
            }
        }
    }
}
pub(super) async fn stream(State(app): State<App>, headers: HeaderMap) -> Result<Response> {
    let user = principal(&app, &headers).await?;
    let permit = app
        .streams
        .clone()
        .try_acquire_owned()
        .map_err(|_| Failure(StatusCode::TOO_MANY_REQUESTS))?;
    {
        let mut users = app.users.lock().map_err(|_| BUSY)?;
        let n = users.entry(user.id.clone()).or_default();
        if *n >= 4 {
            return Err(Failure(StatusCode::TOO_MANY_REQUESTS));
        }
        *n += 1;
    }
    let slot = Slot(app.clone(), user.id.clone());
    let (tx, rx) =
        tokio::sync::mpsc::channel::<std::result::Result<Event, std::convert::Infallible>>(2);
    tokio::spawn(async move {
        let _resources = (permit, slot);
        let mut last = None;
        while !app.draining.load(std::sync::atomic::Ordering::Relaxed)
            && principal(&app, &headers).await.is_ok()
        {
            let Ok(items) = inbox(&app, &user.id, "").await else {
                break;
            };
            if last.as_ref() != Some(&items) {
                if tx
                    .try_send(Ok(Event::default()
                        .event("notifications")
                        .data(json!({"data":items}).to_string())))
                    .is_err()
                {
                    break;
                }
                last = Some(items);
            }
            tokio::select! {_=tx.closed()=>break,_=tokio::time::sleep(std::time::Duration::from_secs(2))=>{}}
        }
    });
    Ok((
        [
            ("cache-control", "no-cache, no-transform"),
            ("x-accel-buffering", "no"),
        ],
        Sse::new(ReceiverStream::new(rx)).keep_alive(KeepAlive::default()),
    )
        .into_response())
}
