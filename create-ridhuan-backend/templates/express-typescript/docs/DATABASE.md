# Database

Read from a PostgreSQL database after every migration of the full template. MySQL has the same tables with its own types. A project without some features has fewer tables.

```mermaid
erDiagram
  Notification ||--o{ EmailJob : "notificationId"
  Permission ||--o{ RolePermission : "permissionId"
  RefreshFamily ||--o{ RefreshToken : "familyId"
  Role ||--o{ RolePermission : "roleId"
  Role ||--o{ User : "roleId"
  User ||--o{ CrudAuditLog : "userId"
  User ||--o{ Notification : "actorId"
  User ||--o{ Notification : "recipientId"
  User ||--o{ NotificationCounter : "recipientId"
  User ||--o{ RefreshFamily : "userId"
  User ||--o{ RefreshToken : "userId"
  User ||--o{ StoredFile : "uploaderId"
  CrudAuditLog {
    text id PK
    text behavior
    text module
    text entityId
    text userId FK
    jsonb before
    jsonb after
    text requestId
    timestamptz createdAt
    text endpointId
    text actorIdSnapshot
  }
  EmailJob {
    text id PK
    text notificationId FK
    varchar recipient
    varchar title
    varchar body
    varchar status
    integer attempts
    timestamptz availableAt
    timestamptz leaseUntil
    text leaseId
    timestamptz completedAt
    timestamptz createdAt
  }
  Notification {
    text id PK
    text recipientId FK
    text actorId FK
    varchar title
    varchar body
    enum emailStatus
    timestamptz readAt
    timestamptz createdAt
    bigint sequence
  }
  NotificationCounter {
    text recipientId PK,FK
    bigint sequence
  }
  Permission {
    text id PK
    text name
    timestamptz createdAt
    timestamptz updatedAt
  }
  RefreshFamily {
    text id PK
    text userId FK
    timestamptz expiresAt
    timestamptz revokedAt
    timestamptz createdAt
  }
  RefreshToken {
    text id PK
    text tokenHash
    text familyId FK
    text userId FK
    timestamptz expiresAt
    timestamptz revokedAt
    timestamptz createdAt
  }
  Role {
    text id PK
    text name
    timestamptz createdAt
    timestamptz updatedAt
  }
  RolePermission {
    text roleId PK,FK
    text permissionId PK,FK
  }
  StoredFile {
    text id PK
    text storage
    text status
    text objectKey
    text originalName
    text mimeType
    integer size
    text uploaderId FK
    timestamptz createdAt
  }
  User {
    text id PK
    text email
    text password
    text roleId FK
    timestamptz deletedAt
    timestamptz createdAt
    timestamptz updatedAt
  }
```

| Table | Holds |
|---|---|
| `CrudAuditLog` | Internal |
| `EmailJob` | Internal |
| `Notification` | Internal |
| `NotificationCounter` | Internal |
| `Permission` | Internal |
| `RefreshFamily` | Internal |
| `RefreshToken` | Internal |
| `Role` | Internal |
| `RolePermission` | Internal |
| `StoredFile` | Internal |
| `User` | Internal |

## Rules

- PostgreSQL and MySQL have separate migration histories. Change both, and never edit a migration that was released.
- Migrations run as their own step, never when the API starts.
- Add an index for every foreign key and for every column that a list sorts or filters by.
- Store times in UTC.
- For a change on a large table, add the new column first, fill it in batches, switch the code, and remove the old column in a later release.
