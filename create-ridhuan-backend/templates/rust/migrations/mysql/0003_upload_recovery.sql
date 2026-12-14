CREATE TABLE pending_uploads (
    upload_id VARCHAR(36) PRIMARY KEY,
    payload MEDIUMBLOB NOT NULL,
    retry_at BIGINT NOT NULL,
    FOREIGN KEY (upload_id) REFERENCES uploads(id)
);
CREATE INDEX pending_uploads_retry ON pending_uploads(retry_at, upload_id);
