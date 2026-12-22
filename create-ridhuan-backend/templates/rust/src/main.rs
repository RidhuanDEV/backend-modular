#![forbid(unsafe_code)]
use modular_rust::{router, store::Store};
use std::{env, time::Duration};
use tokio::{net::TcpListener, signal, sync::oneshot, time::timeout};

async fn shutdown() {
    #[cfg(unix)]
    {
        let Ok(mut term) = signal::unix::signal(signal::unix::SignalKind::terminate()) else {
            return;
        };
        tokio::select! {
            _ = signal::ctrl_c()=>{},
            _ = term.recv()=>{},
        }
    }
    #[cfg(not(unix))]
    let _ = signal::ctrl_c().await;
}

fn check_ready() -> Result<(), &'static str> {
    use std::io::{BufRead, BufReader, Write};
    let mut stream = std::net::TcpStream::connect_timeout(
        &([127, 0, 0, 1], 8080).into(),
        Duration::from_secs(1),
    )
    .map_err(|_| "not listening")?;
    stream
        .set_read_timeout(Some(Duration::from_secs(2)))
        .map_err(|_| "health timeout")?;
    stream
        .write_all(b"GET /ready HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n")
        .map_err(|_| "health write failed")?;
    let mut status = String::new();
    BufReader::new(stream)
        .read_line(&mut status)
        .map_err(|_| "health read failed")?;
    if status.starts_with("HTTP/1.1 200 ") {
        Ok(())
    } else {
        Err("not ready")
    }
}

#[tokio::main]
async fn main() -> Result<(), &'static str> {
    // @feature:otel || redis || email-worker || uploads:start
    rustls::crypto::aws_lc_rs::default_provider()
        .install_default()
        .map_err(|_| "TLS provider already configured")?;
    // @feature:otel || redis || email-worker || uploads:end
    tracing_subscriber::fmt()
        .json()
        .with_max_level(tracing::Level::INFO)
        .init();
    let args: Vec<_> = env::args_os().skip(1).collect();
    let mode = match args.as_slice() {
        [] => "api",
        [arg] => arg.to_str().ok_or("invalid command")?,
        _ => return Err("expected one supported subcommand or no arguments"),
    };
    if mode == "check-ready" {
        return check_ready();
    }
    let provider = env::var("DB_PROVIDER").map_err(|_| "missing DB_PROVIDER")?;
    let url = env::var("DATABASE_URL").map_err(|_| "missing DATABASE_URL")?;
    let store = Store::connect(&provider, &url).await?;
    if mode == "migrate" {
        return store.migrate().await;
    }
    use modular_rust::modules::App;
    match mode {
        // @feature:uploads:start
        "recover-uploads" => return App::recover_uploads(&store).await,
        // @feature:uploads:end
        // @feature:auth:start
        "seed" => return App::seed(&store).await,
        // @feature:auth:end
        // @feature:email-worker:start
        "worker" => {
            let draining = std::sync::atomic::AtomicBool::new(false);
            let worker = App::worker(&store, &draining);
            tokio::pin!(worker);
            tokio::select! {
              result=&mut worker=>return result,
              _=shutdown()=>{draining.store(true,std::sync::atomic::Ordering::Relaxed);
              return timeout(Duration::from_secs(25),worker).await.map_err(|_|"worker timeout")?}
            }
        }
        // @feature:email-worker:end
        "api" => {}
        _ => return Err("invalid command"),
    }
    let port = env::var("APP_PORT")
        .unwrap_or_else(|_| "8080".into())
        .parse::<u16>()
        .ok()
        .filter(|p| *p != 0)
        .ok_or("invalid APP_PORT")?;
    let app = App::new(store.clone())?;
    let draining = app.draining.clone();
    // @feature:otel:start
    let telemetry = modular_rust::modules::telemetry()?;
    // @feature:otel:end
    let host = match env::var("APP_BIND").as_deref() {
        Err(_) | Ok("127.0.0.1") => "127.0.0.1",
        Ok("0.0.0.0") => "0.0.0.0",
        _ => return Err("invalid APP_BIND"),
    };
    let listener = TcpListener::bind((host, port))
        .await
        .map_err(|_| "cannot bind listener")?;
    let service = router(store.clone(), app)?;
    let (tx, rx) = oneshot::channel();
    let server = axum::serve(
        listener,
        service.into_make_service_with_connect_info::<std::net::SocketAddr>(),
    )
    .with_graceful_shutdown(async {
        let _ = rx.await;
    });
    let server = std::future::IntoFuture::into_future(server);
    tokio::pin!(server);
    tokio::select! {
        result=&mut server=>result.map_err(|_|"server failed")?,
        _=shutdown()=>{
            draining.store(true,std::sync::atomic::Ordering::Relaxed);let _=tx.send(());
            timeout(Duration::from_secs(10),server).await.map_err(|_|"shutdown timeout")?.map_err(|_|"server failed")?;
        }
    }
    // @feature:otel:start
    if let Some(provider) = telemetry {
        tokio::task::spawn_blocking(move || provider.shutdown())
            .await
            .map_err(|_| "trace thread failed")?
            .map_err(|_| "trace shutdown failed")?;
    }
    // @feature:otel:end
    timeout(Duration::from_secs(5), store.close())
        .await
        .map_err(|_| "pool close timeout")?;
    Ok(())
}
