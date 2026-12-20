# Database

Read from a PostgreSQL database after every migration of the full template. MySQL has the same tables with its own types. A project without some features has fewer tables.

```mermaid
erDiagram
  notifications ||--o{ email_jobs : "notification_id"
  permissions ||--o{ role_permissions : "permission_id"
  refresh_families ||--o{ auth_refresh_tokens : "family_id"
  roles ||--o{ role_permissions : "role_id"
  roles ||--o{ users : "role_id"
  users ||--o{ activity_logs : "user_id"
  users ||--o{ auth_refresh_tokens : "user_id"
  users ||--o{ notification_counters : "recipient_id"
  users ||--o{ notifications : "actor_id"
  users ||--o{ notifications : "recipient_id"
  users ||--o{ refresh_families : "user_id"
  users ||--o{ stored_files : "uploader_id"
  activity_logs {
    uuid id PK
    text behavior
    text module
    text entity_id
    uuid user_id FK
    text actor_id_snapshot
    jsonb before
    jsonb after
    text request_id
    text endpoint_id
    timestamptz created_at
  }
  auth_refresh_tokens {
    uuid id PK
    uuid family_id FK
    uuid user_id FK
    bytea token_hash UK
    timestamptz expires_at
    timestamptz created_at
    timestamptz revoked_at
  }
  email_jobs {
    uuid id PK
    uuid notification_id FK
    varchar recipient
    varchar title
    varchar body
    varchar status
    integer attempts
    timestamptz available_at
    uuid lease_id
    timestamptz lease_until
    timestamptz completed_at
    timestamptz created_at
  }
  notification_counters {
    uuid recipient_id PK,FK
    bigint sequence
  }
  notifications {
    uuid id PK
    uuid recipient_id FK
    uuid actor_id FK
    varchar title
    varchar body
    text email_status
    timestamptz read_at
    timestamptz created_at
    bigint sequence
  }
  permissions {
    uuid id PK
    text name UK
    timestamptz created_at
    timestamptz updated_at
  }
  refresh_families {
    uuid id PK
    uuid user_id FK
    timestamptz created_at
    timestamptz expires_at
    timestamptz revoked_at
  }
  role_permissions {
    uuid role_id PK,FK
    uuid permission_id PK,FK
  }
  roles {
    uuid id PK
    text name UK
    timestamptz created_at
    timestamptz updated_at
  }
  stored_files {
    uuid id PK
    text storage
    text status
    text object_key UK
    text original_name
    text mime_type
    bigint size
    uuid uploader_id FK
    timestamptz created_at
  }
  users {
    uuid id PK
    text email UK
    text password
    uuid role_id FK
    timestamptz deleted_at
    timestamptz created_at
    timestamptz updated_at
  }
```

| Table | Holds |
|---|---|
| `activity_logs` | Audit entries. They keep the actor even after the account is gone |
| `auth_refresh_tokens` | Only hashes of refresh tokens, never the tokens |
| `email_jobs` | Emails that wait for the worker |
| `notification_counters` | Last sequence per recipient, for live streams |
| `notifications` | Messages for one recipient |
| `permissions` | Names that the registry checks |
| `refresh_families` | One row per sign-in |
| `role_permissions` | Which role holds which permission |
| `roles` | Each user has one role |
| `stored_files` | Details of uploaded files. The bytes are elsewhere |
| `users` | Accounts. Deleting one only marks the row |

## Rules

- PostgreSQL and MySQL have separate migration histories. Change both, and never edit a migration that was released.
- Migrations run as their own step, never when the API starts.
- Add an index for every foreign key and for every column that a list sorts or filters by.
- Store times in UTC.
- For a change on a large table, add the new column first, fill it in batches, switch the code, and remove the old column in a later release.
