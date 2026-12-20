use super::*;
use axum::extract::{Multipart, Path};

use crate::selection::STORAGE;
use object_store::{ObjectStore, PutMode, PutOptions, local::LocalFileSystem};

const UNSUPPORTED: Failure = Failure(StatusCode::BAD_REQUEST, "Choose a PNG, JPEG or PDF file");
const TOO_LARGE: Failure = Failure(StatusCode::PAYLOAD_TOO_LARGE, "This file is too large");

pub(super) fn storage() -> std::result::Result<Arc<dyn ObjectStore>, &'static str> {
    let setting = |key: &str| {
        env::var(key)
            .ok()
            .filter(|s| !s.trim().is_empty() && !s.chars().any(char::is_control))
            .ok_or("missing storage configuration")
    };
    match STORAGE {
        "local" => {
            let path = std::path::PathBuf::from(setting("UPLOAD_DIR")?);
            if !path.is_absolute()
                || !path.is_dir()
                || path.parent().is_none()
                || path
                    .components()
                    .any(|part| matches!(part, std::path::Component::ParentDir))
                || path
                    .ancestors()
                    .any(|part| part.symlink_metadata().map_or(true, |m| m.is_symlink()))
            {
                return Err("use a private canonical upload directory");
            }
            Ok(Arc::new(
                LocalFileSystem::new_with_prefix(path).map_err(|_| "invalid upload directory")?,
            ))
        }
        // @variant:s3:start
        "s3" => {
            let mut builder = object_store::aws::AmazonS3Builder::new()
                .with_bucket_name(setting("S3_BUCKET")?)
                .with_region(setting("S3_REGION")?)
                .with_access_key_id(setting("S3_ACCESS_KEY")?)
                .with_secret_access_key(setting("S3_SECRET_KEY")?);
            if env::var("S3_ENDPOINT").is_ok_and(|url| !url.is_empty()) {
                let url = setting("S3_ENDPOINT")?
                    .parse::<reqwest::Url>()
                    .map_err(|_| "invalid S3 endpoint")?;
                let local = url.scheme() == "http"
                    && url.host_str() == Some("127.0.0.1")
                    && env::var("APP_ENV").as_deref() == Ok("test");
                if (!local && url.scheme() != "https")
                    || !url.username().is_empty()
                    || url.password().is_some()
                    || url.query().is_some()
                    || url.fragment().is_some()
                {
                    return Err("invalid S3 endpoint");
                }
                builder = builder
                    .with_endpoint(url.to_string().trim_end_matches('/'))
                    .with_allow_http(local);
            }
            Ok(Arc::new(
                builder.build().map_err(|_| "invalid S3 settings")?,
            ))
        }
        // @variant:s3:end
        _ => Err("unsupported storage"),
    }
}

const TYPES: [(&str, &str); 3] = [
    ("image/png", "png"),
    ("image/jpeg", "jpg"),
    ("application/pdf", "pdf"),
];
/// Enough for a 100 megapixel photo. A small file can otherwise expand without end.
const DECODED_LIMIT: usize = 400_000_000;

pub(super) fn limit() -> std::result::Result<usize, &'static str> {
    env::var("UPLOAD_MAX_BYTES")
        .unwrap_or_else(|_| "10485760".to_owned())
        .parse()
        .ok()
        // The MySQL column that stages the bytes holds just under 16 MiB.
        .filter(|size| (1..=15_728_640).contains(size))
        .ok_or("UPLOAD_MAX_BYTES must be between 1 and 15728640")
}

/// The browser's type is only a claim, so the content has to match it.
fn valid(mime: &str, bytes: &[u8]) -> bool {
    match mime {
        "image/png" => decodes(bytes),
        "image/jpeg" => bytes.starts_with(&[0xFF, 0xD8, 0xFF]),
        "application/pdf" => bytes.starts_with(b"%PDF-"),
        _ => false,
    }
}
/// Reads row by row, so memory stays at one row for any image size.
fn decodes(bytes: &[u8]) -> bool {
    let Ok(mut reader) = png::Decoder::new(std::io::Cursor::new(bytes)).read_info() else {
        return false;
    };
    if reader
        .output_buffer_size()
        .is_none_or(|size| size > DECODED_LIMIT)
    {
        return false;
    }
    loop {
        match reader.next_row() {
            Ok(Some(_)) => {}
            Ok(None) => return reader.finish().is_ok(),
            Err(_) => return false,
        }
    }
}
/// Browsers may send a path. The name is only shown, never used to store the file.
fn display_name(raw: &str) -> String {
    let last = raw.rsplit(['/', '\\']).next().unwrap_or_default();
    let name: String = last.chars().filter(|c| !c.is_control()).take(255).collect();
    let name = name.trim();
    if name.is_empty() { "file" } else { name }.to_owned()
}

pub(super) async fn upload(
    State(app): State<App>,
    user: User,
    mut form: Multipart,
) -> Result<impl IntoResponse> {
    let field = form.next_field().await.map_err(|_| BAD)?.ok_or(BAD)?;
    if field.name() != Some("file") {
        return Err(BAD);
    }
    let name = display_name(field.file_name().ok_or(BAD)?);
    let claimed = field.content_type().unwrap_or_default();
    let (mime, _) = TYPES
        .into_iter()
        .find(|(mime, _)| *mime == claimed)
        .ok_or(UNSUPPORTED)?;
    let bytes = field
        .bytes()
        .await
        .map_err(|error| match error.status() {
            StatusCode::PAYLOAD_TOO_LARGE => TOO_LARGE,
            _ => BAD,
        })?
        .to_vec();
    let size = bytes.len();
    if size > app.upload_limit {
        return Err(TOO_LARGE);
    }
    if form.next_field().await.map_err(|_| BAD)?.is_some() {
        return Err(BAD);
    }
    let permit = app.hashes.clone().try_acquire_owned().map_err(|_| BUSY)?;
    let bytes = tokio::task::spawn_blocking(move || {
        let _permit = permit;
        valid(mime, &bytes).then_some(bytes)
    })
    .await
    .map_err(|_| BUSY)?
    .ok_or(UNSUPPORTED)?;
    let key = id();
    database!(app.store, pool, q, {
        let mut tx = pool.begin().await?;
        sqlx::query(q!("INSERT INTO uploads(id,owner_id,size_bytes,storage_driver,created_at,original_name,mime_type) VALUES($1,$2,$3,$4,$5,$6,$7)","INSERT INTO uploads(id,owner_id,size_bytes,storage_driver,created_at,original_name,mime_type) VALUES(?,?,?,?,?,?,?)"))
        .bind(&key).bind(&user.id).bind(size as i64).bind(STORAGE).bind(now()).bind(name).bind(mime).execute(&mut *tx).await?;
        sqlx::query(q!(
            "INSERT INTO pending_uploads(upload_id,payload,retry_at) VALUES($1,$2,$3)",
            "INSERT INTO pending_uploads(upload_id,payload,retry_at) VALUES(?,?,?)"
        ))
        .bind(&key)
        .bind(&bytes)
        .bind(now() + 60)
        .execute(&mut *tx)
        .await?;
        audit!(tx, q, &user.id, "upload.reserved");
        tx.commit().await?;
    });
    let reserved = Reserved {
        key: key.clone(),
        owner: user.id,
        mime: mime.to_owned(),
        bytes,
    };
    complete(&app.store, app.uploads.as_deref().ok_or(BUSY)?, reserved).await?;
    let (_, file) = details(&app, &key).await?.ok_or(MISSING)?;
    Ok((StatusCode::CREATED, data(file)))
}

/// A file whose bytes stay in the database until the storage confirms them.
struct Reserved {
    key: String,
    owner: String,
    mime: String,
    bytes: Vec<u8>,
}
async fn complete(store: &Store, storage: &dyn ObjectStore, upload: Reserved) -> Result<()> {
    use object_store::ObjectStoreExt;
    let Reserved {
        key,
        owner,
        mime,
        bytes,
    } = upload;
    let (_, extension) = TYPES
        .into_iter()
        .find(|(known, _)| *known == mime)
        .ok_or(BAD)?;
    let path = object_store::path::Path::from(format!("{key}.{extension}"));
    let payload = axum::body::Bytes::from(bytes);
    let result = storage
        .put_opts(
            &path,
            payload.clone().into(),
            PutOptions {
                mode: PutMode::Create,
                ..Default::default()
            },
        )
        .await;
    match result {
        Ok(_) => {}
        Err(
            object_store::Error::AlreadyExists { .. } | object_store::Error::Precondition { .. },
        ) => {
            let size = payload.len() as u64;
            if storage.head(&path).await.map_err(|_| BUSY)?.size != size
                || storage.get_range(&path, 0..size).await.map_err(|_| BUSY)? != payload
            {
                return Err(IN_USE);
            }
        }
        Err(_) => return Err(BUSY),
    }
    database!(store, pool, q, {
        let mut tx = pool.begin().await?;
        let changed = sqlx::query(q!(
            "UPDATE uploads SET ready=TRUE WHERE id=$1 AND ready=FALSE",
            "UPDATE uploads SET ready=TRUE WHERE id=? AND ready=FALSE"
        ))
        .bind(&key)
        .execute(&mut *tx)
        .await?;
        if changed.rows_affected() == 1 {
            sqlx::query(q!(
                "DELETE FROM pending_uploads WHERE upload_id=$1",
                "DELETE FROM pending_uploads WHERE upload_id=?"
            ))
            .bind(&key)
            .execute(&mut *tx)
            .await?;
            audit!(tx, q, &owner, "upload.create");
        }
        tx.commit().await?;
    });
    Ok(())
}

async fn claim(store: &Store) -> Result<Option<Reserved>> {
    database!(store, pool, q, {
        let mut tx = pool.begin().await?;
        let row=sqlx::query_as::<_,(String,String,String,Vec<u8>)>(q!(
            "SELECT u.id,u.owner_id,u.mime_type,p.payload FROM pending_uploads p JOIN uploads u ON u.id=p.upload_id WHERE p.retry_at<=$1 AND u.storage_driver=$2 AND u.ready=FALSE ORDER BY p.retry_at,p.upload_id LIMIT 1 FOR UPDATE SKIP LOCKED",
            "SELECT u.id,u.owner_id,u.mime_type,p.payload FROM pending_uploads p JOIN uploads u ON u.id=p.upload_id WHERE p.retry_at<=? AND u.storage_driver=? AND u.ready=FALSE ORDER BY p.retry_at,p.upload_id LIMIT 1 FOR UPDATE SKIP LOCKED"
        )).bind(now()).bind(STORAGE).fetch_optional(&mut *tx).await?;
        if let Some((key, ..)) = &row {
            sqlx::query(q!(
                "UPDATE pending_uploads SET retry_at=$1 WHERE upload_id=$2",
                "UPDATE pending_uploads SET retry_at=? WHERE upload_id=?"
            ))
            .bind(now() + 300)
            .bind(key)
            .execute(&mut *tx)
            .await?;
        }
        tx.commit().await?;
        Ok(row.map(|(key, owner, mime, bytes)| Reserved {
            key,
            owner,
            mime,
            bytes,
        }))
    })
}

pub(super) async fn recover(store: &Store) -> std::result::Result<(), &'static str> {
    let target = storage()?;
    let mut failed = 0;
    let mut recovered = 0;
    for _ in 0..100 {
        let Some(upload) = claim(store).await.map_err(|_| "upload claim failed")? else {
            break;
        };
        if !valid(&upload.mime, &upload.bytes)
            || !matches!(
                tokio::time::timeout(
                    std::time::Duration::from_secs(15),
                    complete(store, target.as_ref(), upload)
                )
                .await,
                Ok(Ok(()))
            )
        {
            failed += 1;
        } else {
            recovered += 1;
        }
    }
    let missing: i64 = database!(store, pool, q, {
        sqlx::query_scalar(q!(
            "SELECT COUNT(*) FROM uploads u LEFT JOIN pending_uploads p ON u.id=p.upload_id WHERE u.ready=FALSE AND u.storage_driver=$1 AND p.upload_id IS NULL",
            "SELECT COUNT(*) FROM uploads u LEFT JOIN pending_uploads p ON u.id=p.upload_id WHERE u.ready=FALSE AND u.storage_driver=? AND p.upload_id IS NULL"
        )).bind(STORAGE).fetch_one(pool).await.map_err(|_|"cannot check incomplete reservations")?
    });
    tracing::info!(failed, recovered, missing, "upload recovery");
    if failed != 0 || missing != 0 {
        return Err("incomplete uploads remain");
    }
    Ok(())
}

/// The owner and the public details of a finished upload.
async fn details(app: &App, key: &str) -> Result<Option<(String, Value)>> {
    let row = database!(app.store, pool, q, {
        sqlx::query_as::<_, (String, String, String, i64, String)>(q!(
            concat!(
                "SELECT owner_id,original_name,mime_type,size_bytes,",
                pg_time!("created_at"),
                " FROM uploads WHERE id=$1 AND ready=TRUE"
            ),
            concat!(
                "SELECT owner_id,original_name,mime_type,size_bytes,",
                my_time!("created_at"),
                " FROM uploads WHERE id=? AND ready=TRUE"
            )
        ))
        .bind(key)
        .fetch_optional(pool)
        .await?
    });
    Ok(row.map(|(owner, name, mime, size, created)| {
        let file = json!({"id":key,"originalName":name,"mimeType":mime,
            "size":size,"createdAt":created});
        (owner, file)
    }))
}
/// Another owner's file looks missing, so its existence is not revealed.
pub(super) async fn metadata(
    State(app): State<App>,
    user: User,
    Path(key): Path<String>,
) -> Result<Json<Value>> {
    let (owner, file) = details(&app, &uuid(&key)?).await?.ok_or(MISSING)?;
    let visible = owner == user.id;
    // @feature:rbac:start
    let visible = visible || (enabled("rbac") && user.is_admin());
    // @feature:rbac:end
    if !visible {
        return Err(MISSING);
    }
    Ok(data(file))
}
