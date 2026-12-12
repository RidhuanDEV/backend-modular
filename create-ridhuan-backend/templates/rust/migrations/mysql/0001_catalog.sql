CREATE TABLE catalog_items (
    id INTEGER PRIMARY KEY,
    title VARCHAR(100) NOT NULL,
    published BOOLEAN NOT NULL DEFAULT FALSE
);

INSERT INTO catalog_items (id, title, published)
VALUES (1, 'Sample', TRUE), (2, 'Draft', FALSE);
