use super::*;
use axum::extract::{Multipart, Path};

use crate::selection::STORAGE;
use object_store::{ObjectStore, PutMode, PutOptions, local::LocalFileSystem};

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

fn valid(bytes: &[u8]) -> bool {
    if !bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        return false;
    }
    let Ok(mut reader) = png::Decoder::new(std::io::Cursor::new(bytes)).read_info() else {
        return false;
    };
    let Some(size) = reader.output_buffer_size().filter(|s| *s <= 8_388_608) else {
        return false;
    };
    reader.info().animation_control.is_none()
        && reader.next_frame(&mut vec![0; size]).is_ok()
        && reader.finish().is_ok()
}

pub(super) async fn upload(
    State(app): State<App>,
    headers: HeaderMap,
    mut form: Multipart,
) -> Result<impl IntoResponse> {
    let user = principal(&app, &headers).await?;
    let field = form.next_field().await.map_err(|_| BAD)?.ok_or(BAD)?;
    if field.name() != Some("file") || field.content_type() != Some("image/png") {
        return Err(BAD);
    }
    let bytes = field.bytes().await.map_err(|_| BAD)?.to_vec();
    let size = bytes.len();
    if size > 1_048_576 || form.next_field().await.map_err(|_| BAD)?.is_some() {
        return Err(BAD);
    }
    let permit = app.hashes.clone().try_acquire_owned().map_err(|_| BUSY)?;
    let bytes = tokio::task::spawn_blocking(move || {
        let _permit = permit;
        valid(&bytes).then_some(bytes)
    })
    .await
    .map_err(|_| BUSY)?
    .ok_or(BAD)?;
    let key = id();
    database!(app.store, pool, q, {
        let mut tx = pool.begin().await?;
        sqlx::query(q!("INSERT INTO uploads(id,owner_id,size_bytes,storage_driver,created_at) VALUES($1,$2,$3,$4,$5)","INSERT INTO uploads(id,owner_id,size_bytes,storage_driver,created_at) VALUES(?,?,?,?,?)"))
        .bind(&key).bind(&user.id).bind(size as i64).bind(STORAGE).bind(now()).execute(&mut *tx).await?;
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
    complete(
        &app.store,
        app.uploads.as_deref().ok_or(BUSY)?,
        &key,
        &user.id,
        bytes,
    )
    .await?;
    Ok((
        StatusCode::CREATED,
        data(json!({"id":key,"mimeType":"image/png","size":size})),
    ))
}

async fn complete(
    store: &Store,
    storage: &dyn ObjectStore,
    key: &str,
    owner: &str,
    bytes: Vec<u8>,
) -> Result<()> {
    use object_store::ObjectStoreExt;
    if Uuid::parse_str(key).is_err() || bytes.len() > 1_048_576 {
        return Err(BAD);
    }
    let path = object_store::path::Path::from(format!("{key}.png"));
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
                return Err(Failure(StatusCode::CONFLICT));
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
        .bind(key)
        .execute(&mut *tx)
        .await?;
        if changed.rows_affected() == 1 {
            sqlx::query(q!(
                "DELETE FROM pending_uploads WHERE upload_id=$1",
                "DELETE FROM pending_uploads WHERE upload_id=?"
            ))
            .bind(key)
            .execute(&mut *tx)
            .await?;
            audit!(tx, q, owner, "upload.create");
        }
        tx.commit().await?;
    });
    Ok(())
}

async fn claim(store: &Store) -> Result<Option<(String, String, Vec<u8>)>> {
    database!(store, pool, q, {
        let mut tx = pool.begin().await?;
        let row=sqlx::query_as::<_,(String,String,Vec<u8>)>(q!(
            "SELECT u.id,u.owner_id,p.payload FROM pending_uploads p JOIN uploads u ON u.id=p.upload_id WHERE p.retry_at<=$1 AND u.storage_driver=$2 AND u.ready=FALSE ORDER BY p.retry_at,p.upload_id LIMIT 1 FOR UPDATE SKIP LOCKED",
            "SELECT u.id,u.owner_id,p.payload FROM pending_uploads p JOIN uploads u ON u.id=p.upload_id WHERE p.retry_at<=? AND u.storage_driver=? AND u.ready=FALSE ORDER BY p.retry_at,p.upload_id LIMIT 1 FOR UPDATE SKIP LOCKED"
        )).bind(now()).bind(STORAGE).fetch_optional(&mut *tx).await?;
        if let Some((key, _, _)) = &row {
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
        Ok(row)
    })
}

pub(super) async fn recover(store: &Store) -> std::result::Result<(), &'static str> {
    let target = storage()?;
    let mut failed = 0;
    let mut recovered = 0;
    for _ in 0..100 {
        let Some((key, owner, bytes)) = claim(store).await.map_err(|_| "upload claim failed")?
        else {
            break;
        };
        if !valid(&bytes)
            || !matches!(
                tokio::time::timeout(
                    std::time::Duration::from_secs(15),
                    complete(store, target.as_ref(), &key, &owner, bytes)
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

pub(super) async fn metadata(
    State(app): State<App>,
    headers: HeaderMap,
    Path(key): Path<String>,
) -> Result<Json<Value>> {
    let user = principal(&app, &headers).await?;
    let size: i64 = database!(app.store, pool, q, {
        sqlx::query_scalar(q!(
            "SELECT size_bytes FROM uploads WHERE id=$1 AND owner_id=$2 AND ready=TRUE",
            "SELECT size_bytes FROM uploads WHERE id=? AND owner_id=? AND ready=TRUE"
        ))
        .bind(&key)
        .bind(user.id)
        .fetch_optional(pool)
        .await?
        .ok_or(MISSING)?
    });
    Ok(data(json!({"id":key,"mimeType":"image/png","size":size})))
}
