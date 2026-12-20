# Database

Read from a PostgreSQL database after every migration of the full template. MySQL has the same tables with its own types. A project without some features has fewer tables.

```mermaid
erDiagram
  notifications ||--o{ email_jobs : "notificationId"
  permissions ||--o{ role_permissions : "permissionId"
  refresh_families ||--o{ refresh_tokens : "familyId"
  roles ||--o{ role_permissions : "roleId"
  roles ||--o{ users : "roleId"
  users ||--o{ activity_logs : "userId"
  users ||--o{ notification_counters : "recipientId"
  users ||--o{ notifications : "actorId"
  users ||--o{ notifications : "recipientId"
  users ||--o{ refresh_families : "userId"
  users ||--o{ refresh_tokens : "userId"
  users ||--o{ stored_files : "uploaderId"
  activity_logs {
    uuid id PK
    varchar behavior
    varchar module
    varchar entityId
    uuid userId FK
    uuid actorIdSnapshot
    jsonb before
    jsonb after
    varchar requestId
    varchar endpointId
    timestamptz createdAt
  }
  email_jobs {
    uuid id PK
    uuid notificationId FK
    varchar recipient
    varchar title
    varchar body
    varchar status
    integer attempts
    timestamptz availableAt
    timestamptz leaseUntil
    uuid leaseId
    timestamptz completedAt
    timestamptz createdAt
  }
  notification_counters {
    uuid recipientId PK,FK
    bigint sequence
  }
  notifications {
    uuid id PK
    uuid recipientId FK
    uuid actorId FK
    varchar title
    varchar body
    enum emailStatus
    timestamptz readAt
    timestamptz createdAt
    bigint sequence
  }
  permissions {
    uuid id PK
    varchar name
    timestamptz createdAt
    timestamptz updatedAt
  }
  refresh_families {
    uuid id PK
    uuid userId FK
    timestamptz expiresAt
    timestamptz revokedAt
    timestamptz createdAt
  }
  refresh_tokens {
    uuid id PK
    varchar tokenHash
    uuid familyId FK
    uuid userId FK
    timestamptz expiresAt
    timestamptz revokedAt
    timestamptz createdAt
  }
  role_permissions {
    uuid roleId PK,FK
    uuid permissionId PK,FK
  }
  roles {
    uuid id PK
    varchar name
    timestamptz createdAt
    timestamptz updatedAt
  }
  stored_files {
    uuid id PK
    varchar storage
    varchar status
    varchar objectKey
    varchar originalName
    varchar mimeType
    integer size
    uuid uploaderId FK
    timestamptz createdAt
  }
  users {
    uuid id PK
    varchar email
    varchar password
    uuid roleId FK
    timestamptz deletedAt
    timestamptz createdAt
    timestamptz updatedAt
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
