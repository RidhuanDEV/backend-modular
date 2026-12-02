CREATE TABLE operation_state (name VARCHAR(64) PRIMARY KEY,generation BIGINT NOT NULL DEFAULT 0,lease_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,lease_until DATETIME(6) NULL) ENGINE=InnoDB;
-- @feature:auth && redis:start
INSERT INTO operation_state(name) VALUES('user_cache');
-- @feature:auth && redis:end
-- @feature:uploads:start
INSERT INTO operation_state(name) VALUES('cleanup_uploads');
-- @feature:uploads:end
