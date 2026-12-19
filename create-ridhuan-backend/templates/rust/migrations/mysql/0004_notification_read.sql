-- @feature:notifications:start
ALTER TABLE notifications ADD COLUMN read_at BIGINT;
-- @feature:notifications:end
