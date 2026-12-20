-- @feature:auth:start
SET LOCAL lock_timeout = '5s';
ALTER TABLE app_users ALTER COLUMN email TYPE VARCHAR(255);
ALTER TABLE app_users ADD COLUMN created_at BIGINT NOT NULL DEFAULT 0;
ALTER TABLE app_users ADD COLUMN updated_at BIGINT NOT NULL DEFAULT 0;
UPDATE app_users SET created_at=EXTRACT(EPOCH FROM now())::BIGINT,updated_at=EXTRACT(EPOCH FROM now())::BIGINT;
CREATE INDEX app_users_role ON app_users(role_id);
CREATE INDEX refresh_sessions_user ON refresh_sessions(user_id);
-- @feature:auth:end
-- @feature:rbac:start
CREATE TABLE permissions (
    id VARCHAR(36) PRIMARY KEY,
    name VARCHAR(128) NOT NULL UNIQUE,
    built_in BOOLEAN NOT NULL DEFAULT FALSE
);
INSERT INTO permissions(id,name,built_in) VALUES
    ('00000000-0000-4000-8000-000000000010','manage_users',TRUE),
    ('00000000-0000-4000-8000-000000000011','manage_roles',TRUE),
    ('00000000-0000-4000-8000-000000000012','manage_permissions',TRUE);
-- @feature:rbac:end
-- @feature:rbac && uploads:start
INSERT INTO permissions(id,name,built_in) VALUES
    ('00000000-0000-4000-8000-000000000013','manage_uploads',TRUE);
-- @feature:rbac && uploads:end
-- @feature:rbac && notifications:start
-- The earlier notifications.send grant keeps its id, so roles that hold it keep it.
INSERT INTO permissions(id,name,built_in) VALUES
    ('00000000-0000-4000-8000-000000000004','manage_notifications',TRUE);
-- @feature:rbac && notifications:end
-- @feature:rbac:start
-- roles.read has no equivalent. Drop it instead of widening it to manage_roles.
DELETE FROM role_permissions WHERE permission_id NOT IN (SELECT id FROM permissions);
INSERT INTO role_permissions(role_id,permission_id)
    SELECT '00000000-0000-4000-8000-000000000001',id FROM permissions;
ALTER TABLE role_permissions ADD CONSTRAINT role_permissions_permission
    FOREIGN KEY(permission_id) REFERENCES permissions(id) ON DELETE CASCADE;
-- @feature:rbac:end
-- @feature:notifications:start
ALTER TABLE notifications ALTER COLUMN title TYPE VARCHAR(160);
ALTER TABLE notifications ALTER COLUMN body TYPE VARCHAR(4000);
ALTER TABLE notifications ADD COLUMN sequence BIGINT NOT NULL DEFAULT 0;
UPDATE notifications SET sequence=numbered.place,
    email_status=CASE WHEN email_status='DISABLED' THEN 'NOT_REQUESTED' ELSE email_status END
    FROM (SELECT id,ROW_NUMBER() OVER (PARTITION BY recipient ORDER BY created_at,id) AS place FROM notifications) numbered
    WHERE numbered.id=notifications.id;
CREATE UNIQUE INDEX recipient_sequence ON notifications(recipient, sequence);
DROP INDEX recipient_date;
-- @feature:notifications:end
-- @feature:uploads:start
ALTER TABLE uploads ADD COLUMN original_name VARCHAR(255) NOT NULL DEFAULT 'file';
ALTER TABLE uploads ADD COLUMN mime_type VARCHAR(40) NOT NULL DEFAULT 'image/png';
-- @feature:uploads:end
