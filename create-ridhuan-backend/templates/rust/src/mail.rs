use super::*;
use lettre::{
    AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor, message::Mailbox,
    transport::smtp::authentication::Credentials,
};
use std::time::Duration;

struct Sender {
    transport: AsyncSmtpTransport<Tokio1Executor>,
    from: Mailbox,
    sink: Option<Mailbox>,
}
impl Sender {
    fn config() -> std::result::Result<Option<Self>, &'static str> {
        let setting = |key: &str| {
            env::var(key)
                .ok()
                .filter(|v| !v.is_empty() && !v.chars().any(char::is_control))
                .ok_or("missing SMTP configuration")
        };
        match env::var("SMTP_ENABLED").as_deref() {
            Err(_) | Ok("false") => return Ok(None),
            Ok("true") => {}
            _ => return Err("invalid SMTP_ENABLED"),
        }
        let address = |key: &str| {
            setting(key)?
                .parse::<Mailbox>()
                .map_err(|_| "invalid SMTP address")
        };
        let sink = if env::var("APP_ENV").as_deref() == Ok("production") {
            None
        } else {
            Some(address("SMTP_SINK")?)
        };
        let host = setting("SMTP_HOST")?;
        let transport = if sink.is_some() && host == "127.0.0.1" {
            AsyncSmtpTransport::<Tokio1Executor>::builder_dangerous(host).port(
                setting("SMTP_PORT")?
                    .parse()
                    .map_err(|_| "invalid SMTP_PORT")?,
            )
        } else {
            AsyncSmtpTransport::<Tokio1Executor>::starttls_relay(&host)
                .map_err(|_| "invalid SMTP_HOST")?
                .credentials(Credentials::new(
                    setting("SMTP_USER")?,
                    setting("SMTP_PASSWORD")?,
                ))
        }
        .timeout(Some(Duration::from_secs(8)))
        .build();
        Ok(Some(Self {
            transport,
            from: address("SMTP_FROM")?,
            sink,
        }))
    }
    async fn send(&self, job: &Job) -> Option<()> {
        if job.title.chars().any(char::is_control) || job.to.chars().any(char::is_control) {
            return None;
        }
        let msg = Message::builder()
            .from(self.from.clone())
            .to(self.sink.clone().unwrap_or(job.to.parse().ok()?))
            .message_id(Some(format!("<{}@notifications.local>", job.key)))
            .subject(&job.title)
            .body(job.body.clone())
            .ok()?;
        self.transport.send(msg).await.ok().map(|_| ())
    }
}
struct Job {
    key: String,
    attempt: i64,
    active: bool,
    lease: String,
    to: String,
    title: String,
    body: String,
}
async fn claim(store: &Store) -> Result<Option<Job>> {
    database!(store, pool, q, {
        let mut tx = pool.begin().await?;
        let Some((key,count))=sqlx::query_as::<_,(String,i64)>(q!("SELECT id,attempts FROM email_jobs WHERE due<=$1 ORDER BY due,id LIMIT 1 FOR UPDATE SKIP LOCKED","SELECT id,attempts FROM email_jobs WHERE due<=? ORDER BY due,id LIMIT 1 FOR UPDATE SKIP LOCKED")).bind(now()).fetch_optional(&mut *tx).await? else{return Ok(None)};
        let (to,title,body,active)=sqlx::query_as::<_,(String,String,String,i32)>(q!("SELECT u.email,n.title,n.body,CASE WHEN u.active THEN 1 ELSE 0 END FROM notifications n JOIN app_users u ON u.id=n.recipient WHERE n.id=$1","SELECT u.email,n.title,n.body,CASE WHEN u.active THEN 1 ELSE 0 END FROM notifications n JOIN app_users u ON u.id=n.recipient WHERE n.id=?")).bind(&key).fetch_one(&mut *tx).await?;
        let lease = id();
        sqlx::query(q!(
            "UPDATE email_jobs SET lease=$1,due=$2,attempts=attempts+1 WHERE id=$3",
            "UPDATE email_jobs SET lease=?,due=?,attempts=attempts+1 WHERE id=?"
        ))
        .bind(&lease)
        .bind(now() + 60)
        .bind(&key)
        .execute(&mut *tx)
        .await?;
        tx.commit().await?;
        Ok(Some(Job {
            key,
            active: active == 1,
            attempt: count + 1,
            lease,
            to,
            title,
            body,
        }))
    })
}
async fn process(store: &Store, sender: Option<&Sender>, job: Job) -> Result<()> {
    let sender = sender.filter(|_| job.active);
    let sent = match sender {
        Some(s) => matches!(
            tokio::time::timeout(Duration::from_secs(12), s.send(&job)).await,
            Ok(Some(()))
        ),
        None => false,
    };
    database!(store, pool, q, {
        let mut tx = pool.begin().await?;
        if !sent && sender.is_some() && job.attempt < 5 {
            let wait = 1 + (Uuid::new_v4().as_u128() % (1 << job.attempt)) as i64;
            sqlx::query(q!(
                "UPDATE email_jobs SET due=$1,lease=NULL WHERE id=$2 AND lease=$3",
                "UPDATE email_jobs SET due=?,lease=NULL WHERE id=? AND lease=?"
            ))
            .bind(now() + wait)
            .bind(job.key)
            .bind(job.lease)
            .execute(&mut *tx)
            .await?;
        } else {
            let deleted = sqlx::query(q!(
                "DELETE FROM email_jobs WHERE id=$1 AND lease=$2",
                "DELETE FROM email_jobs WHERE id=? AND lease=?"
            ))
            .bind(&job.key)
            .bind(job.lease)
            .execute(&mut *tx)
            .await?;
            if deleted.rows_affected() == 1 {
                sqlx::query(q!(
                    "UPDATE notifications SET email_status=$1 WHERE id=$2",
                    "UPDATE notifications SET email_status=? WHERE id=?"
                ))
                .bind(if sent { "SENT" } else { "FAILED" })
                .bind(job.key)
                .execute(&mut *tx)
                .await?;
                audit!(tx, q, "worker", "email.completed");
            }
        }
        tx.commit().await?;
    });
    Ok(())
}
pub(super) async fn run(
    store: &Store,
    draining: &std::sync::atomic::AtomicBool,
) -> std::result::Result<(), &'static str> {
    let sender = Sender::config()?;
    while !draining.load(std::sync::atomic::Ordering::Relaxed) {
        match claim(store).await.map_err(|_| "email claim failed")? {
            Some(job) => process(store, sender.as_ref(), job)
                .await
                .map_err(|_| "email completion failed")?,
            None => tokio::time::sleep(Duration::from_millis(500)).await,
        }
    }
    Ok(())
}
