import "reflect-metadata";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import request from "supertest";
import type { INestApplication } from "@nestjs/common";
import type { Prisma } from "../generated/prisma/client";
import { AuditService } from "../common/audit/audit.service";
import { endpointRegistry } from "../common/endpoint/endpoint.registry";
import { PrismaService } from "../platform/database/prisma.service";

let app: INestApplication;
let prisma: PrismaService;
function field(value: unknown, key: string): unknown {
  assert.ok(value && typeof value === "object" && key in value);
  return (value as Record<string, unknown>)[key];
}
function textField(value: unknown, key: string): string {
  const result = field(value, key);
  assert.equal(typeof result, "string");
  return result as string;
}
before(async () => {
  process.env.RATE_LIMIT_AUTH_MAX = "100";
  const { createApp } = await import("../main");
  app = await createApp();
  prisma = app.get(PrismaService);
});
after(async () => {
  if (app) await app.close();
});

test("search is case insensitive, escapes wildcards and counts beyond the page", async () => {
  const login = await request(app.getHttpServer())
    .post("/api/auth/login")
    .send({
      email: process.env.ADMIN_EMAIL,
      password: process.env.ADMIN_PASSWORD,
    });
  assert.equal(login.status, 200);
  const authorization = `Bearer ${textField(field(login.body, "data"), "token")}`;
  const prefix = `search_${randomUUID().replaceAll("-", "")}`;
  const ids: string[] = [];
  try {
    for (const suffix of ["%one", "%two", "Xthree"]) {
      const created = await request(app.getHttpServer())
        .post("/api/roles")
        .set("Authorization", authorization)
        .send({ name: prefix + suffix });
      assert.equal(created.status, 201);
      ids.push(textField(field(created.body, "data"), "id"));
    }
    const first = await request(app.getHttpServer())
      .get("/api/roles")
      .query({
        search: prefix.toUpperCase() + "%",
        limit: 1,
        sortBy: "name",
        orderBy: "asc",
      })
      .set("Authorization", authorization);
    assert.equal(first.status, 200);
    assert.equal(field(field(first.body, "meta"), "totalItems"), 2);
    assert.deepEqual(
      (field(first.body, "data") as Record<string, unknown>[]).map(
        (row) => row.id,
      ),
      [ids[0]],
    );
    const second = await request(app.getHttpServer())
      .get("/api/roles")
      .query({
        search: prefix.toUpperCase() + "%",
        limit: 1,
        page: 2,
        sortBy: "name",
        orderBy: "asc",
      })
      .set("Authorization", authorization);
    assert.equal(second.status, 200);
    assert.deepEqual(
      (field(second.body, "data") as Record<string, unknown>[]).map(
        (row) => row.id,
      ),
      [ids[1]],
    );
  } finally {
    for (const id of ids)
      await request(app.getHttpServer())
        .delete(`/api/roles/${id}`)
        .set("Authorization", authorization);
  }
});

test("auth refresh rotation, replay revocation and public DTO", async () => {
  const email = `integration-${randomUUID()}@example.com`;
  const registered = await request(app.getHttpServer())
    .post("/api/auth/register")
    .send({ email, password: "strong-password-123" });
  assert.equal(registered.status, 201);
  assert.deepEqual(
    Object.keys(
      field(registered.body, "data") as Record<string, unknown>,
    ).sort(),
    ["createdAt", "email", "id", "roleId", "updatedAt"],
  );
  const login = await request(app.getHttpServer())
    .post("/api/auth/login")
    .send({ email, password: "strong-password-123" });
  assert.equal(login.status, 200);
  const data = field(login.body, "data");
  assert.deepEqual(Object.keys(data as Record<string, unknown>).sort(), [
    "refreshToken",
    "token",
  ]);
  const token = textField(data, "token");
  const refreshToken = textField(data, "refreshToken");
  const me = await request(app.getHttpServer())
    .get("/api/auth/me")
    .set("Authorization", `Bearer ${token}`);
  assert.equal(me.status, 200);
  const user = field(me.body, "data");
  assert.deepEqual(Object.keys(user as Record<string, unknown>).sort(), [
    "createdAt",
    "email",
    "id",
    "permissions",
    "roleId",
    "updatedAt",
  ]);
  assert.deepEqual(field(user, "permissions"), []);
  const rotated = await request(app.getHttpServer())
    .post("/api/auth/refresh")
    .send({ refreshToken });
  assert.equal(rotated.status, 200);
  const replacement = textField(field(rotated.body, "data"), "refreshToken");
  assert.equal(
    (
      await request(app.getHttpServer())
        .post("/api/auth/refresh")
        .send({ refreshToken })
    ).status,
    401,
  );
  assert.equal(
    (
      await request(app.getHttpServer())
        .post("/api/auth/refresh")
        .send({ refreshToken: replacement })
    ).status,
    401,
  );
  const logout = await request(app.getHttpServer())
    .post("/api/auth/logout")
    .send({ refreshToken: "unknown-refresh-token-with-enough-length" });
  assert.equal(logout.status, 204);
  assert.equal(logout.text, "");
});

test("refresh rotation never extends the absolute session lifetime", async () => {
  const email = `lifetime-${randomUUID()}@example.com`;
  await request(app.getHttpServer())
    .post("/api/auth/register")
    .send({ email, password: "strong-password-123" });
  const login = await request(app.getHttpServer())
    .post("/api/auth/login")
    .send({ email, password: "strong-password-123" });
  assert.equal(login.status, 200);
  const first = textField(field(login.body, "data"), "refreshToken");
  const lifetimes = async (raw: string) => {
    const token = await prisma.refreshToken.findUniqueOrThrow({
      where: { tokenHash: createHash("sha256").update(raw).digest("hex") },
      include: { family: true },
    });
    return {
      family: token.family.expiresAt.getTime() - token.createdAt.getTime(),
      token: token.expiresAt.getTime() - token.createdAt.getTime(),
      familyExpiresAt: token.family.expiresAt,
      familyId: token.familyId,
    };
  };
  const day = 86400000;
  const issued = await lifetimes(first);
  assert.ok(Math.abs(issued.family - 90 * day) < 60000);
  assert.ok(Math.abs(issued.token - 30 * day) < 60000);
  const rotated = await request(app.getHttpServer())
    .post("/api/auth/refresh")
    .send({ refreshToken: first });
  assert.equal(rotated.status, 200);
  const second = textField(field(rotated.body, "data"), "refreshToken");
  const after = await lifetimes(second);
  assert.equal(
    after.familyExpiresAt.getTime(),
    issued.familyExpiresAt.getTime(),
  );
  await prisma.refreshFamily.update({
    where: { id: after.familyId },
    data: { expiresAt: new Date(Date.now() - 1000) },
  });
  const expired = await request(app.getHttpServer())
    .post("/api/auth/refresh")
    .send({ refreshToken: second });
  assert.equal(expired.status, 401);
});

test("admin CRUD writes public data and activity logs", async () => {
  const login = await request(app.getHttpServer())
    .post("/api/auth/login")
    .send({
      email: process.env.ADMIN_EMAIL,
      password: process.env.ADMIN_PASSWORD,
    });
  assert.equal(login.status, 200);
  const token = textField(field(login.body, "data"), "token");
  const userRole = await prisma.role.findUniqueOrThrow({
    where: { name: "user" },
  });
  const email = `created-${randomUUID()}@example.com`;
  const created = await request(app.getHttpServer())
    .post("/api/users")
    .set("Authorization", `Bearer ${token}`)
    .send({ email, password: "new-password-123", roleId: userRole.id });
  assert.equal(created.status, 201);
  const id = textField(field(created.body, "data"), "id");
  assert.equal(
    (field(created.body, "data") as Record<string, unknown>).password,
    undefined,
  );
  const updated = await request(app.getHttpServer())
    .patch(`/api/users/${id}`)
    .set("Authorization", `Bearer ${token}`)
    .send({ email: `updated-${randomUUID()}@example.com` });
  assert.equal(updated.status, 200);
  const removed = await request(app.getHttpServer())
    .delete(`/api/users/${id}`)
    .set("Authorization", `Bearer ${token}`);
  assert.equal(removed.status, 204);
  assert.equal(
    (
      await request(app.getHttpServer())
        .get(`/api/users/${id}`)
        .set("Authorization", `Bearer ${token}`)
    ).status,
    404,
  );
  const logs = await prisma.activityLog.count({
    where: { module: "user", entityId: id },
  });
  assert.equal(logs, 3);
});

test("local upload accepts signature and returns only metadata", async () => {
  const login = await request(app.getHttpServer())
    .post("/api/auth/login")
    .send({
      email: process.env.ADMIN_EMAIL,
      password: process.env.ADMIN_PASSWORD,
    });
  const token = textField(field(login.body, "data"), "token");
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL/nwAAAABJRU5ErkJggg==",
    "base64",
  );
  const uploaded = await request(app.getHttpServer())
    .post("/api/upload")
    .set("Authorization", `Bearer ${token}`)
    .attach("file", png, { filename: "dot.png", contentType: "image/png" });
  assert.equal(uploaded.status, 201);
  const id = textField(field(uploaded.body, "data"), "id");
  const metadata = await request(app.getHttpServer())
    .get(`/api/upload/${id}`)
    .set("Authorization", `Bearer ${token}`);
  assert.equal(metadata.status, 200);
  assert.equal(
    (field(metadata.body, "data") as Record<string, unknown>).objectKey,
    undefined,
  );
  const invalid = await request(app.getHttpServer())
    .post("/api/upload")
    .set("Authorization", `Bearer ${token}`)
    .attach("file", Buffer.from("fake"), {
      filename: "bad.png",
      contentType: "image/png",
    });
  assert.equal(invalid.status, 400);
  const oversized = await request(app.getHttpServer())
    .post("/api/upload")
    .set("Authorization", `Bearer ${token}`)
    .attach("file", Buffer.alloc(10_485_761), {
      filename: "large.png",
      contentType: "image/png",
    });
  assert.equal(oversized.status, 413);
});

test("role and permission changes preserve public DTO and audit records", async () => {
  const login = await request(app.getHttpServer())
    .post("/api/auth/login")
    .send({
      email: process.env.ADMIN_EMAIL,
      password: process.env.ADMIN_PASSWORD,
    });
  const token = textField(field(login.body, "data"), "token");
  const authorization = `Bearer ${token}`;
  const permissionName = `perm_${randomUUID().replaceAll("-", "")}`;
  const permission = await request(app.getHttpServer())
    .post("/api/permissions")
    .set("Authorization", authorization)
    .send({ name: permissionName });
  assert.equal(permission.status, 201);
  const permissionId = textField(field(permission.body, "data"), "id");
  const roleName = `role_${randomUUID().replaceAll("-", "")}`;
  const role = await request(app.getHttpServer())
    .post("/api/roles")
    .set("Authorization", authorization)
    .send({ name: roleName });
  assert.equal(role.status, 201);
  const roleId = textField(field(role.body, "data"), "id");
  const assigned = await request(app.getHttpServer())
    .post(`/api/roles/${roleId}/permissions`)
    .set("Authorization", authorization)
    .send({ permissionIds: [permissionId] });
  assert.equal(assigned.status, 200);
  assert.deepEqual(field(field(assigned.body, "data"), "permissions"), [
    {
      id: permissionId,
      name: permissionName,
      permission: { id: permissionId, name: permissionName },
    },
  ]);
  assert.equal(
    await prisma.activityLog.count({
      where: { module: "roles", entityId: roleId },
    }),
    2,
  );
  assert.equal(
    (
      await request(app.getHttpServer())
        .delete(`/api/roles/${roleId}`)
        .set("Authorization", authorization)
    ).status,
    204,
  );
  assert.equal(
    (
      await request(app.getHttpServer())
        .delete(`/api/permissions/${permissionId}`)
        .set("Authorization", authorization)
    ).status,
    204,
  );
});

test("a required audit failure rolls back the business mutation", async () => {
  const login = await request(app.getHttpServer())
    .post("/api/auth/login")
    .send({
      email: process.env.ADMIN_EMAIL,
      password: process.env.ADMIN_PASSWORD,
    });
  const token = textField(field(login.body, "data"), "token");
  const name = `rollback_${randomUUID().replaceAll("-", "")}`;
  const mysql = process.env.DB_PROVIDER === "mysql";
  if (mysql)
    await prisma.$executeRawUnsafe(
      "ALTER TABLE activity_logs ADD CONSTRAINT reject_permission_audit CHECK (endpointId <> 'permission.create' OR requestId <> 'audit-rollback-fixture')",
    );
  else {
    await prisma.$executeRawUnsafe(`CREATE FUNCTION reject_permission_audit() RETURNS trigger AS $$
    BEGIN IF NEW."endpointId" = 'permission.create' THEN RAISE EXCEPTION 'audit test failure'; END IF;
    RETURN NEW; END; $$ LANGUAGE plpgsql`);
    await prisma.$executeRawUnsafe(`CREATE TRIGGER reject_permission_audit_insert BEFORE INSERT ON activity_logs
    FOR EACH ROW EXECUTE FUNCTION reject_permission_audit()`);
  }
  try {
    const response = await request(app.getHttpServer())
      .post("/api/permissions")
      .set("Authorization", `Bearer ${token}`)
      .set("X-Request-ID", "audit-rollback-fixture")
      .send({ name });
    assert.equal(response.status, 500);
    assert.equal(await prisma.permission.count({ where: { name } }), 0);
    const optionalName = `optional_${randomUUID().replaceAll("-", "")}`;
    const audit = app.get(AuditService);
    await audit.transact(async (tx) => {
      const created = await tx.permission.create({
        data: { name: optionalName },
      });
      return [
        created,
        {
          endpointId: "permission.create",
          policy: {
            ...endpointRegistry["permission.create"],
            audit: "optional",
          },
          behavior: "created",
          module: "permissions",
          entityId: created.id,
          requestId: "audit-rollback-fixture",
        },
      ] as const;
    });
    assert.equal(
      await prisma.permission.count({ where: { name: optionalName } }),
      1,
    );
  } finally {
    await prisma.$executeRawUnsafe(
      mysql
        ? "ALTER TABLE activity_logs DROP CHECK reject_permission_audit"
        : "DROP TRIGGER reject_permission_audit_insert ON activity_logs",
    );
    if (!mysql)
      await prisma.$executeRawUnsafe("DROP FUNCTION reject_permission_audit()");
  }
});

test("notifications persist, stream to their recipient, mark read and report disabled SMTP", async () => {
  const email = `notify-${randomUUID()}@example.com`;
  const registered = await request(app.getHttpServer())
    .post("/api/auth/register")
    .send({ email, password: "strong-password-123" });
  assert.equal(registered.status, 201);
  const recipientId = textField(field(registered.body, "data"), "id");
  const recipientLogin = await request(app.getHttpServer())
    .post("/api/auth/login")
    .send({ email, password: "strong-password-123" });
  const recipientToken = textField(field(recipientLogin.body, "data"), "token");
  const adminLogin = await request(app.getHttpServer())
    .post("/api/auth/login")
    .send({
      email: process.env.ADMIN_EMAIL,
      password: process.env.ADMIN_PASSWORD,
    });
  const adminToken = textField(field(adminLogin.body, "data"), "token");
  const denied = await request(app.getHttpServer())
    .post("/api/notifications")
    .set("Authorization", `Bearer ${recipientToken}`)
    .send({ recipientId, title: "Hello", body: "Your update" });
  assert.equal(denied.status, 403);
  const created = await request(app.getHttpServer())
    .post("/api/notifications")
    .set("Authorization", `Bearer ${adminToken}`)
    .send({
      recipientId,
      title: "Hello",
      body: "Your update",
      sendEmail: true,
    });
  assert.equal(created.status, 201);
  const value = field(created.body, "data");
  const id = textField(value, "id");
  assert.equal(field(value, "emailStatus"), "FAILED");
  const list = await request(app.getHttpServer())
    .get("/api/notifications")
    .set("Authorization", `Bearer ${recipientToken}`);
  assert.equal(list.status, 200);
  assert.ok(
    (field(list.body, "data") as Array<{ id: string }>).some(
      (item) => item.id === id,
    ),
  );
  // Exercise the actual transport and cancel after receiving the persisted event.
  if (!app.getHttpServer().listening) await app.listen(0, "127.0.0.1");
  const streamAbort = new AbortController();
  const streamTimer = setTimeout(() => streamAbort.abort(), 10000);
  try {
    const stream = await fetch(
      `${await app.getUrl()}/api/notifications/stream`,
      {
        headers: { authorization: `Bearer ${recipientToken}` },
        signal: streamAbort.signal,
      },
    );
    assert.equal(stream.status, 200);
    assert.match(
      stream.headers.get("content-type") ?? "",
      /text\/event-stream/,
    );
    assert.ok(stream.body);
    const reader = stream.body.getReader();
    let events = "";
    while (!events.includes(`id: ${id}\n`)) {
      const chunk = await reader.read();
      assert.equal(chunk.done, false);
      events += new TextDecoder().decode(chunk.value);
    }
    await reader.cancel();
  } finally {
    clearTimeout(streamTimer);
    streamAbort.abort();
  }
  const wrongRecipient = await request(app.getHttpServer())
    .patch(`/api/notifications/${id}/read`)
    .set("Authorization", `Bearer ${adminToken}`);
  assert.equal(wrongRecipient.status, 404);
  const read = await request(app.getHttpServer())
    .patch(`/api/notifications/${id}/read`)
    .set("Authorization", `Bearer ${recipientToken}`);
  assert.equal(read.status, 200);
  assert.equal(typeof field(field(read.body, "data"), "readAt"), "string");
  assert.equal(
    await prisma.activityLog.count({
      where: { module: "notifications", entityId: id },
    }),
    2,
  );
});

test("user and role managers cannot grant privileges they do not hold", async () => {
  const bcrypt = (await import("bcrypt")).default;
  const suffix = randomUUID();
  const permissions = await prisma.permission.findMany({
    where: {
      name: { in: ["manage_users", "manage_roles", "manage_permissions"] },
    },
  });
  const byName = new Map(permissions.map((item) => [item.name, item.id]));
  const managerRole = await prisma.role.create({
    data: { name: `priv_manager_${suffix}` },
  });
  const plainRole = await prisma.role.create({
    data: { name: `priv_plain_${suffix}` },
  });
  await prisma.rolePermission.createMany({
    data: ["manage_users", "manage_roles"].map((name) => ({
      roleId: managerRole.id,
      permissionId: byName.get(name)!,
    })),
  });
  const adminRole = await prisma.role.findUniqueOrThrow({
    where: { name: "admin" },
  });
  const password = "manager-password-123";
  const manager = await prisma.user.create({
    data: {
      email: `manager-${suffix}@example.com`,
      password: await bcrypt.hash(password, 4),
      roleId: managerRole.id,
    },
  });
  const plain = await prisma.user.create({
    data: {
      email: `plain-${suffix}@example.com`,
      password: "unused",
      roleId: plainRole.id,
    },
  });
  const admin = await prisma.user.findFirstOrThrow({
    where: { roleId: adminRole.id, deletedAt: null },
  });
  const login = await request(app.getHttpServer())
    .post("/api/auth/login")
    .send({ email: manager.email, password });
  assert.equal(login.status, 200);
  const token = textField(field(login.body, "data"), "token");
  const call = (
    method: "patch" | "post" | "delete",
    path: string,
    body?: object,
  ) =>
    request(app.getHttpServer())
      [method](path)
      .set("Authorization", `Bearer ${token}`)
      .send(body);
  assert.equal(
    (await call("patch", `/api/users/${plain.id}`, { roleId: adminRole.id }))
      .status,
    403,
  );
  assert.equal(
    (
      await call("post", "/api/users", {
        email: `new-${suffix}@example.com`,
        password: "secret-123",
        roleId: adminRole.id,
      })
    ).status,
    403,
  );
  assert.equal((await call("delete", `/api/users/${admin.id}`)).status, 403);
  assert.equal(
    (
      await call("post", `/api/roles/${managerRole.id}/permissions`, {
        permissionIds: [...byName.values()],
      })
    ).status,
    403,
  );
  assert.equal(
    (await call("patch", `/api/users/${plain.id}`, { roleId: managerRole.id }))
      .status,
    200,
  );
  assert.equal((await call("delete", `/api/users/${plain.id}`)).status, 204);
});

test("system RBAC primitives, last root user, session revocation and file ownership", async () => {
  const suffix = randomUUID();
  const login = await request(app.getHttpServer())
    .post("/api/auth/login")
    .send({
      email: process.env.ADMIN_EMAIL,
      password: process.env.ADMIN_PASSWORD,
    });
  const authorization = `Bearer ${textField(field(login.body, "data"), "token")}`;
  const call = (
    method: "get" | "patch" | "post" | "delete",
    path: string,
    body?: object,
    auth = authorization,
  ) =>
    request(app.getHttpServer())
      [method](path)
      .set("Authorization", auth)
      .send(body);
  const manageUsers = await prisma.permission.findUniqueOrThrow({
    where: { name: "manage_users" },
  });
  const manageUploads = await prisma.permission.findUniqueOrThrow({
    where: { name: "manage_uploads" },
  });
  const adminRole = await prisma.role.findUniqueOrThrow({
    where: { name: "admin" },
  });
  const userRole = await prisma.role.findUniqueOrThrow({
    where: { name: "user" },
  });
  // RBAC only: a new permission is granted to every role managing permissions.
  const createdPermission = await call("post", "/api/permissions", {
    name: `custom_${suffix}`,
  });
  assert.equal(createdPermission.status, 201);
  const custom = await prisma.permission.findUniqueOrThrow({
    where: { name: `custom_${suffix}` },
  });
  assert.ok(
    await prisma.rolePermission.findFirst({
      where: { roleId: adminRole.id, permissionId: custom.id },
    }),
  );
  // F-01: system permissions are immutable and their names are reserved.
  assert.equal(
    (
      await call("patch", `/api/permissions/${manageUsers.id}`, {
        name: `x_${suffix}`,
      })
    ).status,
    403,
  );
  assert.equal(
    (await call("delete", `/api/permissions/${manageUsers.id}`)).status,
    403,
  );
  assert.equal(
    (
      await call("patch", `/api/permissions/${custom.id}`, {
        name: "manage_users",
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await call("patch", `/api/permissions/${custom.id}`, {
        name: `renamed_${suffix}`,
      })
    ).status,
    200,
  );
  // F-02: system roles keep their names, cannot be deleted; root keeps system permissions.
  assert.equal(
    (await call("patch", `/api/roles/${userRole.id}`, { name: `x_${suffix}` }))
      .status,
    403,
  );
  assert.equal((await call("delete", `/api/roles/${userRole.id}`)).status, 403);
  assert.equal(
    (await call("post", "/api/roles", { name: "admin" })).status,
    403,
  );
  // F-07: files are readable by their uploader and root users only.
  const bcrypt = (await import("bcrypt")).default;
  const uploaderRole = await prisma.role.create({
    data: { name: `uploader_${suffix}` },
  });
  await prisma.rolePermission.create({
    data: { roleId: uploaderRole.id, permissionId: manageUploads.id },
  });
  const password = "member-password-123";
  const member = await prisma.user.create({
    data: {
      email: `member-${suffix}@example.com`,
      password: await bcrypt.hash(password, 4),
      roleId: uploaderRole.id,
    },
  });
  const admin = await prisma.user.findFirstOrThrow({
    where: { email: process.env.ADMIN_EMAIL!.toLowerCase() },
  });
  const file = await prisma.storedFile.create({
    data: {
      storage: "local",
      objectKey: randomUUID(),
      originalName: "a.pdf",
      mimeType: "application/pdf",
      size: 1,
      uploaderId: admin.id,
    },
  });
  const memberLogin = await request(app.getHttpServer())
    .post("/api/auth/login")
    .send({ email: member.email, password });
  assert.equal(memberLogin.status, 200);
  const memberAuth = `Bearer ${textField(field(memberLogin.body, "data"), "token")}`;
  assert.equal(
    (await call("get", `/api/upload/${file.id}`, undefined, memberAuth)).status,
    404,
  );
  assert.equal((await call("get", `/api/upload/${file.id}`)).status, 200);
  // F-10: a role change revokes the user's refresh sessions.
  const otherRole = await prisma.role.create({
    data: { name: `other_${suffix}` },
  });
  assert.equal(
    (await call("patch", `/api/users/${member.id}`, { roleId: otherRole.id }))
      .status,
    200,
  );
  assert.equal(
    await prisma.refreshFamily.count({
      where: { userId: member.id, revokedAt: null },
    }),
    0,
  );
  // F-09: no change may leave a system permission without an active holder,
  // whether by demoting the last holder or stripping the role's permissions.
  const { guardSystemPermissionHolders } =
    await import("../common/auth/privilege");
  const changes = [
    (tx: Prisma.TransactionClient) =>
      tx.user.update({
        where: { id: admin.id },
        data: { roleId: otherRole.id },
      }),
    (tx: Prisma.TransactionClient) =>
      tx.rolePermission.deleteMany({
        where: { roleId: adminRole.id, permissionId: { not: custom.id } },
      }),
  ];
  for (const change of changes) {
    await assert.rejects(
      prisma.$transaction(async (tx) => {
        await tx.user.updateMany({
          where: { id: { not: admin.id }, deletedAt: null },
          data: { deletedAt: new Date() },
        });
        const holders = await guardSystemPermissionHolders(tx);
        await change(tx);
        await holders();
        throw new Error("expected lockout guard");
      }),
      (error: unknown) =>
        error instanceof Error && /no active user holding/.test(error.message),
    );
  }
  await prisma.storedFile.delete({ where: { id: file.id } });
});
