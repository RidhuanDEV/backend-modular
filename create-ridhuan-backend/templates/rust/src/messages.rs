use super::*;
use axum::extract::{Path, Query};
use axum::response::sse::{Event, KeepAlive, Sse};
use std::time::Duration;
use tokio_stream::wrappers::ReceiverStream;

const PAGE: usize = 50;
const POLL: Duration = Duration::from_secs(2);
/// A client that reads slower than this is dropped. It resumes from its last event.
const SLOW: Duration = Duration::from_secs(10);
const NO_CURSOR: Failure = Failure(StatusCode::BAD_REQUEST, "Unknown notification cursor");

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Message {
    recipient_id: String,
    title: String,
    body: String,
    #[serde(default)]
    send_email: bool,
}

type Row = (String, String, String, String, Option<String>, String, i64);
macro_rules! rows {
    ($executor:expr,$q:ident,$uid:expr,$pg:literal,$my:literal $(,$bind:expr)*) => {
        sqlx::query_as::<_, Row>($q!(
            concat!(
                "SELECT id,title,body,email_status,",
                pg_time!("read_at"),
                ",",
                pg_time!("created_at"),
                ",sequence FROM notifications WHERE recipient=$1 AND ",
                $pg
            ),
            concat!(
                "SELECT id,title,body,email_status,",
                my_time!("read_at"),
                ",",
                my_time!("created_at"),
                ",sequence FROM notifications WHERE recipient=? AND ",
                $my
            )
        ))
        .bind($uid)
        $(.bind($bind))*
        .fetch_all($executor)
        .await?
    };
}
fn item(uid: &str, (id, title, body, status, read, created, _): Row) -> Value {
    json!({"id":id,"recipientId":uid,"title":title,"body":body,
        "emailStatus":status,"readAt":read,"createdAt":created})
}

pub(super) async fn create(
    State(app): State<App>,
    user: User,
    Json(m): Json<Message>,
) -> Result<impl IntoResponse> {
    let recipient = uuid(&m.recipient_id)?;
    let title = text(&m.title, 160)?;
    let body = text(&m.body, 4000)?;
    // The title becomes the email subject, where a line break would add headers.
    if title.chars().any(char::is_control) || (m.send_email && !enabled("email-worker")) {
        return Err(BAD);
    }
    let status = if m.send_email {
        "PENDING"
    } else {
        "NOT_REQUESTED"
    };
    let key = id();
    let saved = database!(app.store, pool, q, {
        let mut tx = pool.begin().await?;
        // Holding the recipient's row makes sequences commit in order. The stream
        // would otherwise skip a lower number that commits late.
        sqlx::query_scalar::<_, String>(q!(
            "SELECT id FROM app_users WHERE id=$1 AND active FOR UPDATE",
            "SELECT id FROM app_users WHERE id=? AND active FOR UPDATE"
        ))
        .bind(&recipient)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or(MISSING)?;
        let last: i64 = sqlx::query_scalar(q!(
            "SELECT COALESCE(MAX(sequence),0) FROM notifications WHERE recipient=$1",
            "SELECT COALESCE(MAX(sequence),0) FROM notifications WHERE recipient=?"
        ))
        .bind(&recipient)
        .fetch_one(&mut *tx)
        .await?;
        sqlx::query(q!(
            "INSERT INTO notifications(id,recipient,title,body,email_status,created_at,sequence) VALUES($1,$2,$3,$4,$5,$6,$7)",
            "INSERT INTO notifications(id,recipient,title,body,email_status,created_at,sequence) VALUES(?,?,?,?,?,?,?)"
        ))
        .bind(&key)
        .bind(&recipient)
        .bind(title)
        .bind(body)
        .bind(status)
        .bind(now())
        .bind(last + 1)
        .execute(&mut *tx)
        .await?;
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
        let saved = rows!(&mut *tx, q, &recipient, "id=$2", "id=?", &key)
            .pop()
            .ok_or(MISSING)?;
        tx.commit().await?;
        saved
    });
    Ok((StatusCode::CREATED, data(item(&recipient, saved))))
}

/// The sequence behind the id of one of the caller's own notifications.
async fn cursor(app: &App, uid: &str, raw: &str) -> Result<i64> {
    let key = uuid(raw).map_err(|_| NO_CURSOR)?;
    let found: Option<i64> = database!(app.store, pool, q, {
        sqlx::query_scalar(q!(
            "SELECT sequence FROM notifications WHERE recipient=$1 AND id=$2",
            "SELECT sequence FROM notifications WHERE recipient=? AND id=?"
        ))
        .bind(uid)
        .bind(&key)
        .fetch_optional(pool)
        .await?
    });
    found.ok_or(NO_CURSOR)
}

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Inbox {
    cursor: Option<String>,
}
/// Newest first. `X-Next-Cursor` names the last item while older ones remain.
pub(super) async fn list(
    State(app): State<App>,
    user: User,
    Query(query): Query<Inbox>,
) -> Result<Response> {
    let before = match query.cursor {
        Some(raw) => cursor(&app, &user.id, &raw).await?,
        None => i64::MAX,
    };
    let mut rows = database!(app.store, pool, q, {
        rows!(
            pool,
            q,
            &user.id,
            "sequence<$2 ORDER BY sequence DESC LIMIT 51",
            "sequence<? ORDER BY sequence DESC LIMIT 51",
            before
        )
    });
    let more = rows.len() > PAGE;
    rows.truncate(PAGE);
    let next = rows.last().filter(|_| more).map(|row| row.0.clone());
    let items = rows.into_iter().map(|row| item(&user.id, row)).collect();
    let mut response = data(Value::Array(items)).into_response();
    if let Some(next) = next {
        let value = next.parse().map_err(|_| BUSY)?;
        response.headers_mut().insert("x-next-cursor", value);
    }
    Ok(response)
}
// Repeating the request keeps the first read time. Another owner's id looks missing.
pub(super) async fn read(
    State(app): State<App>,
    user: User,
    Path(key): Path<String>,
) -> Result<Json<Value>> {
    let key = uuid(&key)?;
    let saved = database!(app.store, pool, q, {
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
        let saved = rows!(&mut *tx, q, &user.id, "id=$2", "id=?", &key).pop();
        tx.commit().await?;
        saved
    });
    Ok(data(item(&user.id, saved.ok_or(MISSING)?)))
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
/// Oldest first after `after`. Without a cursor only unread items are sent.
async fn batch(app: &App, uid: &str, after: Option<i64>) -> Result<Vec<Row>> {
    Ok(database!(app.store, pool, q, {
        rows!(
            pool,
            q,
            uid,
            "sequence>$2 AND ($3=1 OR read_at IS NULL) ORDER BY sequence LIMIT 50",
            "sequence>? AND (?=1 OR read_at IS NULL) ORDER BY sequence LIMIT 50",
            after.unwrap_or(0),
            i32::from(after.is_some())
        )
    }))
}
/// One `notification` event per item. Its id is the `Last-Event-ID` to resume from.
pub(super) async fn stream(
    State(app): State<App>,
    user: User,
    headers: HeaderMap,
) -> Result<Response> {
    let mut after = match headers.get("last-event-id") {
        Some(value) => {
            let raw = value.to_str().map_err(|_| NO_CURSOR)?;
            Some(cursor(&app, &user.id, raw).await?)
        }
        None => None,
    };
    let permit = app
        .streams
        .clone()
        .try_acquire_owned()
        .map_err(|_| CROWDED)?;
    {
        let mut users = app.users.lock().map_err(|_| BUSY)?;
        let n = users.entry(user.id.clone()).or_default();
        if *n >= 4 {
            return Err(CROWDED);
        }
        *n += 1;
    }
    let slot = Slot(app.clone(), user.id.clone());
    let (tx, rx) =
        tokio::sync::mpsc::channel::<std::result::Result<Event, std::convert::Infallible>>(2);
    tokio::spawn(async move {
        let _resources = (permit, slot);
        // Checked on every round, so signing out or losing access ends the stream.
        while !app.draining.load(std::sync::atomic::Ordering::Relaxed)
            && identity::principal(&app, &headers, false).await.is_ok()
        {
            let Ok(rows) = batch(&app, &user.id, after).await else {
                break;
            };
            let full = rows.len() == PAGE;
            for row in rows {
                let (id, sequence) = (row.0.clone(), row.6);
                let event = Event::default()
                    .id(id)
                    .event("notification")
                    .data(item(&user.id, row).to_string());
                if tx.send_timeout(Ok(event), SLOW).await.is_err() {
                    return;
                }
                after = Some(sequence);
            }
            if full {
                continue;
            }
            tokio::select! {
                _ = tx.closed() => break,
                _ = tokio::time::sleep(POLL) => {}
            }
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
