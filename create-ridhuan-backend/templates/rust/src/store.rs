use sqlx::{MySqlPool, PgPool, mysql::MySqlPoolOptions, postgres::PgPoolOptions};
use std::time::Duration;

#[derive(Clone)]
pub enum Store {
    Postgres(PgPool),
    MySql(MySqlPool),
}

fn matches_provider(provider: &str, url: &str) -> bool {
    matches!((provider, url.split_once("://")),
        ("postgresql", Some(("postgresql" | "postgres", rest))) | ("mysql", Some(("mysql", rest))) if !rest.is_empty())
}

impl Store {
    pub async fn connect(provider: &str, url: &str) -> Result<Self, &'static str> {
        if !matches_provider(provider, url) {
            return Err("DB_PROVIDER does not match DATABASE_URL");
        }
        let timeout = Duration::from_secs(5);
        match provider {
            "postgresql" => PgPoolOptions::new()
                .max_connections(5)
                .acquire_timeout(timeout)
                .connect(url)
                .await
                .map(Self::Postgres),
            "mysql" => MySqlPoolOptions::new()
                .max_connections(5)
                .acquire_timeout(timeout)
                .connect(url)
                .await
                .map(Self::MySql),
            _ => return Err("unsupported provider"),
        }
        .map_err(|_| "database unavailable")
    }

    pub async fn migrate(&self) -> Result<(), &'static str> {
        match self {
            Self::Postgres(pool) => sqlx::migrate!("./migrations/postgresql").run(pool).await,
            Self::MySql(pool) => sqlx::migrate!("./migrations/mysql").run(pool).await,
        }
        .map_err(|_| "migration failed")
    }

    pub async fn title(&self, id: i32) -> Result<Option<String>, sqlx::Error> {
        match self {
            Self::Postgres(pool) => {
                sqlx::query_scalar(
                    "SELECT title FROM catalog_items WHERE id = $1 AND published = TRUE",
                )
                .bind(id)
                .fetch_optional(pool)
                .await
            }
            Self::MySql(pool) => {
                sqlx::query_scalar(
                    "SELECT title FROM catalog_items WHERE id = ? AND published = TRUE",
                )
                .bind(id)
                .fetch_optional(pool)
                .await
            }
        }
    }

    pub async fn close(&self) {
        match self {
            Self::Postgres(pool) => pool.close().await,
            Self::MySql(pool) => pool.close().await,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn provider_must_match() {
        assert!(matches_provider("postgresql", "postgres://localhost/db"));
        assert!(matches_provider("mysql", "mysql://localhost/db"));
        assert!(!matches_provider("postgresql", "mysql://localhost/db"));
        assert!(!matches_provider("sqlite", "sqlite://local"));
        assert!(!matches_provider("mysql", "mysql://"));
    }
}
