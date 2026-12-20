# Database

Read from a PostgreSQL database after every migration of the full template. MySQL has the same tables with its own types. A project without some features has fewer tables.

```mermaid
erDiagram
  notifications ||--o{ email_jobs : "notification_id"
  permissions ||--o{ role_permissions : "permission_id"
  refresh_families ||--o{ refresh_tokens : "family_id"
  roles ||--o{ role_permissions : "role_id"
  roles ||--o{ users : "role_id"
  users ||--o{ activity_logs : "user_id"
  users ||--o{ notification_counters : "recipient_id"
  users ||--o{ notifications : "actor_id"
  users ||--o{ notifications : "recipient_id"
  users ||--o{ refresh_families : "user_id"
  users ||--o{ refresh_tokens : "user_id"
  users ||--o{ stored_files : "uploader_id"
  activity_logs {
    uuid id PK
    varchar behavior
    varchar module
    uuid entity_id
    uuid user_id FK
    uuid actor_id_snapshot
    jsonb before
    jsonb after
    varchar request_id
    varchar endpoint_id
    timestamptz created_at
    timestamptz updated_at
  }
  email_jobs {
    uuid id PK
    uuid notification_id FK
    varchar recipient
    varchar title
    text body
    varchar status
    integer attempts
    timestamptz available_at
    uuid lease_id
    timestamptz lease_until
    timestamptz completed_at
    timestamptz created_at
    timestamptz updated_at
  }
  notification_counters {
    uuid recipient_id PK,FK
    bigint sequence
    timestamptz created_at
    timestamptz updated_at
  }
  notifications {
    uuid id PK
    uuid recipient_id FK
    uuid actor_id FK
    varchar title
    text body
    varchar email_status
    timestamptz read_at
    timestamptz created_at
    timestamptz updated_at
    bigint sequence UK
  }
  permissions {
    uuid id PK
    varchar name UK
    timestamptz created_at
    timestamptz updated_at
  }
  refresh_families {
    uuid id PK
    uuid user_id FK
    timestamptz expires_at
    timestamptz revoked_at
    timestamptz created_at
    timestamptz updated_at
  }
  refresh_tokens {
    uuid id PK
    uuid family_id FK
    uuid user_id FK
    varchar token_hash UK
    timestamptz expires_at
    timestamptz consumed_at
    timestamptz created_at
    timestamptz updated_at
  }
  role_permissions {
    uuid role_id PK,FK
    uuid permission_id PK,FK
    timestamptz created_at
    timestamptz updated_at
  }
  roles {
    uuid id PK
    varchar name UK
    timestamptz created_at
    timestamptz updated_at
  }
  stored_files {
    uuid id PK
    varchar storage
    varchar status
    varchar object_key UK
    varchar original_name
    varchar mime_type
    integer size
    uuid uploader_id FK
    timestamptz created_at
    timestamptz updated_at
  }
  users {
    uuid id PK
    varchar email UK
    varchar password
    uuid role_id FK
    timestamptz deleted_at
    timestamptz created_at
    timestamptz updated_at
  }
```

| Table | Holds |
|---|---|
| `activity_logs` | Audit entries. They keep the actor even after the account is gone |
| `email_jobs` | Emails that wait for the worker |
| `notification_counters` | Last sequence per recipient, for live streams |
| `notifications` | Messages for one recipient |
| `permissions` | Names that the registry checks |
| `refresh_families` | One row per sign-in |
| `refresh_tokens` | Only hashes of refresh tokens, never the tokens |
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
