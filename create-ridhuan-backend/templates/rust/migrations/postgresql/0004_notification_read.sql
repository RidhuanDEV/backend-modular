-- @feature:notifications:start
SET LOCAL lock_timeout = '5s';
ALTER TABLE notifications ADD COLUMN read_at BIGINT;
-- @feature:notifications:end
