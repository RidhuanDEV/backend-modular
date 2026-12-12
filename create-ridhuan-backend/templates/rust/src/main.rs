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

#[tokio::main]
async fn main() -> Result<(), &'static str> {
    tracing_subscriber::fmt()
        .json()
        .with_max_level(tracing::Level::INFO)
        .init();
    let args: Vec<_> = env::args_os().skip(1).collect();
    let migrate = match args.as_slice() {
        [] => false,
        [arg] if arg == "migrate" => true,
        _ => return Err("expected migrate or no arguments"),
    };
    let provider = env::var("DB_PROVIDER").map_err(|_| "missing DB_PROVIDER")?;
    let url = env::var("DATABASE_URL").map_err(|_| "missing DATABASE_URL")?;
    let port = env::var("APP_PORT")
        .unwrap_or_else(|_| "8080".into())
        .parse::<u16>()
        .ok()
        .filter(|p| *p != 0)
        .ok_or("invalid APP_PORT")?;
    let store = Store::connect(&provider, &url).await?;
    if migrate {
        return store.migrate().await;
    }
    let listener = TcpListener::bind(("127.0.0.1", port))
        .await
        .map_err(|_| "cannot bind listener")?;
    let (tx, rx) = oneshot::channel();
    let server = axum::serve(listener, router(store.clone())).with_graceful_shutdown(async {
        let _ = rx.await;
    });
    let server = std::future::IntoFuture::into_future(server);
    tokio::pin!(server);
    tokio::select! {
        result=&mut server=>result.map_err(|_|"server failed")?,
        _=shutdown()=>{
            let _=tx.send(());
            timeout(Duration::from_secs(10),server).await.map_err(|_|"shutdown timeout")?.map_err(|_|"server failed")?;
        }
    }
    timeout(Duration::from_secs(5), store.close())
        .await
        .map_err(|_| "pool close timeout")?;
    Ok(())
}
