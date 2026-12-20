import re
from pathlib import Path
from typing import Literal, Self
from urllib.parse import unquote, urlsplit

from pydantic import BaseModel, Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

DatabaseProvider = Literal["postgresql", "mysql"]


class GeneratedProject(BaseModel):
    databaseProvider: DatabaseProvider


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    environment: Literal["development", "test", "production"] = "development"
    port: int = Field(default=8000, ge=1, le=65535)
    db_provider: DatabaseProvider = "postgresql"
    database_url: SecretStr = SecretStr(
        "postgresql://backend:backend@localhost:5432/backend"
    )
    database_tls: Literal["disable", "verify-full"] = "disable"
    database_ca_file: Path | None = None
    # @feature:auth:start
    jwt_secret: SecretStr = SecretStr("")
    jwt_issuer: str = "modular-fastapi"
    jwt_audience: str = "modular-fastapi-api"
    refresh_token_idle_days: int = Field(default=30, ge=1, le=3650)
    refresh_token_absolute_days: int = Field(default=90, ge=1, le=3650)
    # @feature:auth:end
    cors_origins: str = "http://localhost:5173,http://localhost:3000"
    endpoint_policies_json: str = "{}"
    app_instance_count: int = Field(default=1, ge=1)
    # @feature:redis:start
    rate_limit_store: Literal["memory", "redis"] = "memory"
    # @feature:redis:end
    # Reverse proxy addresses whose X-Forwarded-For is trusted (comma separated); empty trusts none.
    forwarded_allow_ips: str = ""
    # API docs reveal every route and schema; off in production unless explicitly enabled.
    docs_enabled: bool | None = None
    # @feature:auth:start
    # body (default) returns the refresh token in JSON; cookie keeps it in an httpOnly cookie.
    refresh_token_transport: Literal["body", "cookie"] = "body"
    refresh_cookie_name: str = Field(
        default="refresh_token", pattern=r"^[A-Za-z0-9_-]{1,64}$"
    )
    # lax/strict for same-site frontends (including sibling subdomains); none for cross-site.
    refresh_cookie_samesite: Literal["lax", "strict", "none"] = "lax"
    refresh_cookie_domain: str | None = Field(
        default=None, pattern=r"^\.?[A-Za-z0-9.-]+$"
    )
    refresh_cookie_secure: bool = True
    rate_limit_auth_max: int = Field(default=20, ge=1)
    rate_limit_auth_window_ms: int = Field(default=900000, ge=1)
    # @feature:auth:end
    rate_limit_public_max: int = Field(default=100, ge=1)
    rate_limit_public_window_ms: int = Field(default=900000, ge=1)
    rate_limit_internal_max: int = Field(default=300, ge=1)
    rate_limit_internal_window_ms: int = Field(default=900000, ge=1)
    # @feature:redis:start
    cache_enabled: bool = False
    # Upper bound for stale access if clearing the cache fails after a change.
    access_cache_ttl_seconds: int = Field(default=60, ge=1, le=300)
    redis_url: SecretStr = SecretStr("redis://localhost:6379")
    redis_namespace: str = "modular-fastapi"
    # @feature:redis:end
    # @feature:uploads:start
    upload_enabled: bool = True
    upload_storage: Literal["local", "s3"] = "local"
    upload_local_dir: Path = Path("uploads")
    upload_max_bytes: int = Field(default=10485760, ge=1, le=104857600)
    upload_allowed_mime: str = "image/png,image/jpeg,application/pdf"
    upload_orphan_grace_hours: int = Field(default=24, ge=1)
    s3_endpoint: str | None = None
    s3_region: str = "us-east-1"
    s3_bucket: str = "backend-uploads"
    s3_access_key_id: SecretStr | None = None
    s3_secret_access_key: SecretStr | None = None
    s3_force_path_style: bool = True
    # @feature:uploads:end
    # @feature:email-worker:start
    smtp_enabled: bool = False
    smtp_host: str = ""
    smtp_port: int = Field(default=587, ge=1, le=65535)
    smtp_secure: bool = False
    smtp_user: str | None = None
    smtp_password: SecretStr | None = None
    smtp_from: str = ""
    smtp_allowlist: str = ""
    # @feature:email-worker:end
    # @feature:auth:start
    admin_email: str = "admin@example.test"
    admin_password: SecretStr | None = None
    # @feature:auth:end
    # @feature:email-worker:start
    worker_concurrency: int = Field(default=2, ge=1, le=16)
    worker_poll_seconds: int = Field(default=3, ge=1)
    worker_lease_seconds: int = Field(default=60, ge=30)
    worker_renew_seconds: int = Field(default=20, ge=1)
    worker_max_attempts: int = Field(default=5, ge=1, le=5)
    # @feature:email-worker:end
    # @feature:auth || audit || uploads || email-worker:start
    cleanup_batch_size: int = Field(default=500, ge=1, le=5000)
    # @feature:auth || audit || uploads || email-worker:end
    # @feature:auth:start
    cleanup_session_days: int = Field(default=30, ge=1)
    # @feature:auth:end
    # @feature:email-worker:start
    cleanup_outbox_days: int = Field(default=30, ge=1)
    # @feature:email-worker:end
    # @feature:audit:start
    cleanup_audit_enabled: bool = False
    cleanup_audit_days: int = Field(default=365, ge=1)
    # @feature:audit:end
    # @feature:otel:start
    otel_enabled: bool = False
    otel_service_name: str = "modular-fastapi"
    otel_exporter_otlp_endpoint: str = "http://localhost:4318"
    # @feature:otel:end

    @property
    def docs_active(self) -> bool:
        return (
            self.docs_enabled
            if self.docs_enabled is not None
            else self.environment != "production"
        )

    @property
    def origins(self) -> list[str]:
        return [
            origin.strip() for origin in self.cors_origins.split(",") if origin.strip()
        ]

    @model_validator(mode="after")
    def validate_deployment(self) -> Self:
        # @feature:auth:start
        if self.refresh_cookie_samesite == "none" and not self.refresh_cookie_secure:
            raise ValueError("SameSite=None cookies must be Secure")
        # @feature:auth:end
        username = unquote(
            urlsplit(self.database_url.get_secret_value()).username or ""
        )
        maximum = 32 if self.db_provider == "mysql" else 63
        if (
            not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", username)
            or len(username) > maximum
        ):
            raise ValueError(
                f"{self.db_provider} username requires ASCII and at most {maximum} characters"
            )
        database = unquote(
            urlsplit(self.database_url.get_secret_value()).path.lstrip("/")
        )
        db_maximum = 64 if self.db_provider == "mysql" else 63
        if (
            not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", database)
            or len(database) > db_maximum
        ):
            raise ValueError(
                f"{self.db_provider} database requires an ASCII identifier and at most {db_maximum} characters"
            )
        # @feature:auth:start
        if self.refresh_token_absolute_days < self.refresh_token_idle_days:
            raise ValueError(
                "REFRESH_TOKEN_ABSOLUTE_DAYS must be at least REFRESH_TOKEN_IDLE_DAYS"
            )
        # @feature:auth:end
        # @feature:audit:start
        if (
            self.cleanup_audit_enabled
            and "cleanup_audit_days" not in self.model_fields_set
        ):
            raise ValueError(
                "CLEANUP_AUDIT_DAYS must be explicit when audit deletion is enabled"
            )
        # @feature:audit:end
        # @feature:otel:start
        if not re.fullmatch(r"[A-Za-z0-9._-]{1,80}", self.otel_service_name):
            raise ValueError("Invalid OTEL_SERVICE_NAME")
        telemetry_url = urlsplit(self.otel_exporter_otlp_endpoint)
        if (
            telemetry_url.scheme not in {"http", "https"}
            or not telemetry_url.hostname
            or telemetry_url.username
            or telemetry_url.query
            or telemetry_url.fragment
        ):
            raise ValueError("Invalid OTEL_EXPORTER_OTLP_ENDPOINT")
        # @feature:otel:end
        # @feature:email-worker:start
        if self.worker_renew_seconds * 2 >= self.worker_lease_seconds:
            raise ValueError(
                "WORKER_RENEW_SECONDS must be less than half the lease duration"
            )
        # @feature:email-worker:end
        # @feature:auth:start
        if len(self.jwt_secret.get_secret_value().encode()) < 32:
            raise ValueError("JWT_SECRET requires at least 32 bytes")
        # @feature:auth:end
        scheme = urlsplit(self.database_url.get_secret_value()).scheme
        if scheme not in (
            {"postgresql", "postgres"}
            if self.db_provider == "postgresql"
            else {"mysql"}
        ):
            raise ValueError("DATABASE_URL does not match DB_PROVIDER")
        if self.database_ca_file is not None and (
            self.database_tls != "verify-full" or not self.database_ca_file.is_file()
        ):
            raise ValueError(
                "DATABASE_CA_FILE requires verify-full and a readable CA file"
            )
        marker = Path("backend-template.json")
        if marker.exists():
            value = GeneratedProject.model_validate_json(
                marker.read_text(encoding="utf-8")
            )
            if value.databaseProvider != self.db_provider:
                raise ValueError("DB_PROVIDER does not match the generated project")
        if self.environment == "production" and (
            not self.origins or "cors_origins" not in self.model_fields_set
        ):
            raise ValueError("Production requires CORS_ORIGINS")
        # @feature:auth:start
        if self.environment == "production":
            if not self.refresh_cookie_secure:
                raise ValueError("Production requires REFRESH_COOKIE_SECURE=true")
            lowered_secret = self.jwt_secret.get_secret_value().lower()
            if any(
                marker in lowered_secret
                for marker in ("change_me", "change_this", "replace", "example")
            ):
                raise ValueError("Production requires a generated JWT_SECRET")
        # @feature:auth:end
        for origin in self.origins:
            parsed = urlsplit(origin)
            if (
                parsed.scheme not in {"http", "https"}
                or not parsed.netloc
                or parsed.path
                or parsed.query
                or parsed.fragment
                or parsed.username
            ):
                raise ValueError("CORS_ORIGINS requires exact HTTP(S) origins")
        # @feature:!redis:start
        multi_instance_blocked = self.app_instance_count > 1
        # @feature:!redis:end
        # @feature:redis:start
        multi_instance_blocked = (
            self.app_instance_count > 1 and self.rate_limit_store != "redis"
        )
        # @feature:redis:end
        if multi_instance_blocked:
            raise ValueError("Multiple instances require RATE_LIMIT_STORE=redis")
        # @feature:email-worker:start
        if self.smtp_enabled and (
            not self.smtp_host
            or not self.smtp_from
            or bool(self.smtp_user) != bool(self.smtp_password)
        ):
            raise ValueError("SMTP requires host, sender and matching credentials")
        # @feature:email-worker:end
        # @feature:uploads:start
        if self.upload_storage == "s3" and (
            not self.s3_access_key_id or not self.s3_secret_access_key
        ):
            raise ValueError("S3 storage requires credentials")
        # @feature:uploads:end
        # @feature:redis:start
        if not self.redis_namespace or any(
            char not in "abcdefghijklmnopqrstuvwxyz0123456789_-"
            for char in self.redis_namespace
        ):
            raise ValueError("Invalid REDIS_NAMESPACE")
        # @feature:redis:end
        # @feature:uploads:start
        if not set(self.upload_allowed_mime.split(",")) <= {
            "image/png",
            "image/jpeg",
            "application/pdf",
        }:
            raise ValueError("Unsupported UPLOAD_ALLOWED_MIME")
        # @feature:uploads:end
        return self
