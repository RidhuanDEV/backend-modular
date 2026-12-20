# Database

Read from a PostgreSQL database after every migration of the full template. MySQL has the same tables with its own types. A project without some features has fewer tables.

```mermaid
erDiagram
  notifications ||--o{ email_jobs : "NotificationId"
  permissions ||--o{ role_permissions : "PermissionId"
  refresh_families ||--o{ refresh_tokens : "FamilyId"
  roles ||--o{ role_permissions : "RoleId"
  roles ||--o{ users : "RoleId"
  users ||--o{ activity_logs : "UserId"
  users ||--o{ notification_counters : "RecipientId"
  users ||--o{ notifications : "ActorId"
  users ||--o{ notifications : "RecipientId"
  users ||--o{ refresh_families : "UserId"
  users ||--o{ refresh_tokens : "UserId"
  users ||--o{ stored_files : "UploaderId"
  activity_logs {
    uuid Id PK
    uuid UserId FK
    uuid ActorIdSnapshot
    text ActorEmailSnapshot
    text Module
    text Behavior
    uuid EntityId
    text EndpointId
    text RequestId
    jsonb Before
    jsonb After
    timestamptz CreatedAt
  }
  cache_generation {
    integer Id PK
    bigint Version
  }
  email_jobs {
    uuid Id PK
    uuid NotificationId FK
    varchar Recipient
    varchar Title
    varchar Body
    varchar Status
    integer Attempts
    timestamptz AvailableAt
    uuid LeaseId
    timestamptz LeaseUntil
    timestamptz CompletedAt
    timestamptz CreatedAt
  }
  notification_counters {
    uuid RecipientId PK,FK
    bigint Sequence
  }
  notifications {
    uuid Id PK
    uuid RecipientId FK
    uuid ActorId FK
    varchar Title
    varchar Body
    varchar EmailStatus
    timestamptz ReadAt
    timestamptz CreatedAt
    bigint Sequence
  }
  permissions {
    uuid Id PK
    varchar Name
    timestamptz CreatedAt
    timestamptz UpdatedAt
  }
  refresh_families {
    uuid Id PK
    uuid UserId FK
    timestamptz CreatedAt
    timestamptz ExpiresAt
    timestamptz RevokedAt
  }
  refresh_tokens {
    uuid Id PK
    varchar TokenHash
    uuid FamilyId FK
    uuid UserId FK
    timestamptz CreatedAt
    timestamptz ExpiresAt
    timestamptz FamilyExpiresAt
    timestamptz RevokedAt
    varchar ReplacedByTokenHash
  }
  role_permissions {
    uuid RoleId PK,FK
    uuid PermissionId PK,FK
  }
  roles {
    uuid Id PK
    varchar Name
    timestamptz CreatedAt
    timestamptz UpdatedAt
  }
  stored_files {
    uuid Id PK
    text Storage
    text ObjectKey
    varchar OriginalName
    text MimeType
    bigint Size
    uuid UploaderId FK
    timestamptz CreatedAt
  }
  users {
    uuid Id PK
    text Email
    text PasswordHash
    uuid RoleId FK
    timestamptz DeletedAt
    timestamptz CreatedAt
    timestamptz UpdatedAt
  }
```

| Table | Holds |
|---|---|
| `activity_logs` | Audit entries. They keep the actor even after the account is gone |
| `cache_generation` | Version number that makes old cached lists invalid |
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
