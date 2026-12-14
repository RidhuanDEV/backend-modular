-- @feature:auth:start
CREATE TABLE roles (
    id VARCHAR(36) PRIMARY KEY,
    name VARCHAR(64) NOT NULL UNIQUE
);
INSERT INTO roles(id,name) VALUES
    ('00000000-0000-4000-8000-000000000001','admin'),
    ('00000000-0000-4000-8000-000000000002','user');
CREATE TABLE role_permissions (
    role_id VARCHAR(36) NOT NULL,
    permission_id VARCHAR(36) NOT NULL,
    PRIMARY KEY(role_id,permission_id),
    FOREIGN KEY(role_id) REFERENCES roles(id) ON DELETE CASCADE
);
CREATE TABLE app_users (
    id VARCHAR(36) PRIMARY KEY,
    email VARCHAR(254) NOT NULL UNIQUE,
    password_hash VARCHAR(120) NOT NULL,
    role_id VARCHAR(36) NOT NULL,
    FOREIGN KEY(role_id) REFERENCES roles(id),
    active BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE TABLE refresh_sessions (
    digest VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    family VARCHAR(36) NOT NULL,
    user_id VARCHAR(36) NOT NULL,
    idle_until BIGINT NOT NULL,
    absolute_until BIGINT NOT NULL,
    consumed BIGINT NOT NULL DEFAULT 0,
    revoked BIGINT NOT NULL DEFAULT 0,
    FOREIGN KEY (user_id) REFERENCES app_users(id)
);
CREATE INDEX session_family ON refresh_sessions(family);
-- @feature:auth:end
-- @feature:audit:start
CREATE TABLE activity_logs (
    id VARCHAR(36) PRIMARY KEY,
    actor VARCHAR(36) NOT NULL,
    action_name VARCHAR(60) NOT NULL,
    created_at BIGINT NOT NULL
);
-- @feature:audit:end
-- @feature:notifications:start
CREATE TABLE notifications (
    id VARCHAR(36) PRIMARY KEY,
    recipient VARCHAR(36) NOT NULL,
    title VARCHAR(140) NOT NULL,
    body VARCHAR(2048) NOT NULL,
    FOREIGN KEY (recipient) REFERENCES app_users(id),
    email_status VARCHAR(16) NOT NULL,
    created_at BIGINT NOT NULL
);
CREATE INDEX recipient_date ON notifications(recipient, created_at, id);
-- @feature:notifications:end
-- @feature:email-worker:start
CREATE TABLE email_jobs (
    id VARCHAR(36) PRIMARY KEY,
    due BIGINT NOT NULL,
    attempts BIGINT NOT NULL DEFAULT 0,
    lease VARCHAR(36),
    FOREIGN KEY (id) REFERENCES notifications(id)
);
CREATE INDEX email_due ON email_jobs(due);
-- @feature:email-worker:end
-- @feature:uploads:start
CREATE TABLE uploads (
    id VARCHAR(36) PRIMARY KEY,
    owner_id VARCHAR(36) NOT NULL,
    size_bytes BIGINT NOT NULL,
    storage_driver VARCHAR(8) NOT NULL,
    ready BOOLEAN NOT NULL DEFAULT FALSE,
    created_at BIGINT NOT NULL,
    FOREIGN KEY (owner_id) REFERENCES app_users(id)
);
-- @feature:uploads:end
