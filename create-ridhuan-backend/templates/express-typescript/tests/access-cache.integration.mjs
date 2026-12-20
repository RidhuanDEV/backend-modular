import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { connect, createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

// @feature:redis && rbac:start
const LIFETIME_SECONDS = 2;

async function freePort() {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  server.close();
  await once(server, "close");
  return port;
}

// Lets the test cut one instance off from Redis without touching the shared server.
async function redisProxy(target) {
  const sockets = new Set();
  let open = true;
  const server = createServer((client) => {
    if (!open) return client.destroy();
    const upstream = connect(Number(target.port || 6379), target.hostname);
    for (const socket of [client, upstream]) {
      sockets.add(socket);
      socket.on("error", () => {});
      socket.on("close", () => {
        sockets.delete(socket);
        client.destroy();
        upstream.destroy();
      });
    }
    client.pipe(upstream).pipe(client);
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const url = new URL(target);
  url.hostname = "127.0.0.1";
  url.port = String(server.address().port);
  return {
    url: url.toString(),
    cut() {
      open = false;
      for (const socket of sockets) socket.destroy();
    },
    restore() {
      open = true;
    },
    async close() {
      this.cut();
      server.close();
      await once(server, "close");
    },
  };
}

test(
  "access changes reach every instance at once and survive a Redis outage",
  {
    skip: !process.env.DATABASE_URL || !process.env.REDIS_URL,
    timeout: 90000,
  },
  async () => {
    process.env.JWT_SECRET ??= "test_secret_at_least_32_characters_long";
    const { prisma } = await import("../dist/config/prisma.js");
    const { signToken } = await import("../dist/core/auth/jwt.service.js");
    const suffix = randomUUID();
    const proxy = await redisProxy(new URL(process.env.REDIS_URL));
    const children = [];
    const start = async (redisUrl) => {
      const port = await freePort();
      const child = spawn(process.execPath, ["dist/server.js"], {
        env: {
          ...process.env,
          PORT: String(port),
          REDIS_URL: redisUrl,
          REDIS_NAMESPACE: `access-${suffix}`,
          CACHE_ENABLED: "true",
          RATE_LIMIT_STORE: "memory",
          RATE_LIMIT_INTERNAL_MAX: "10000",
          ACCESS_CACHE_TTL_SECONDS: String(LIFETIME_SECONDS),
        },
        stdio: "ignore",
      });
      children.push(child);
      const base = `http://127.0.0.1:${port}`;
      for (let attempt = 0; attempt < 100; attempt++) {
        assert.equal(child.exitCode, null, "instance stopped early");
        try {
          if ((await fetch(`${base}/live`)).ok) break;
        } catch {
          /* still starting */
        }
        await delay(100);
      }
      return async (token, path, method = "GET", body) => {
        const response = await fetch(base + path, {
          method,
          headers: {
            authorization: `Bearer ${token}`,
            ...(body ? { "content-type": "application/json" } : {}),
          },
          ...(body ? { body: JSON.stringify(body) } : {}),
        });
        await response.arrayBuffer();
        return response.status;
      };
    };
    const ids = { users: [], roles: [] };
    try {
      const names = ["manage_users", "manage_roles", "manage_permissions"];
      await prisma.permission.createMany({
        data: names.map((name) => ({ name })),
        skipDuplicates: true,
      });
      const permissions = new Map(
        (
          await prisma.permission.findMany({ where: { name: { in: names } } })
        ).map((item) => [item.name, item.id]),
      );
      const createRole = async (label, granted) => {
        const role = await prisma.role.create({
          data: {
            name: `${label}_${suffix}`,
            permissions: {
              create: granted.map((name) => ({
                permissionId: permissions.get(name),
              })),
            },
          },
        });
        ids.roles.push(role.id);
        return role.id;
      };
      const createUser = async (label, roleId) => {
        const user = await prisma.user.create({
          data: {
            email: `${label}_${suffix}@example.test`,
            password: "x",
            roleId,
          },
        });
        ids.users.push(user.id);
        return {
          id: user.id,
          token: signToken({ id: user.id, email: user.email, roleId }),
        };
      };
      const grant = (roleId) =>
        prisma.rolePermission.create({
          data: { roleId, permissionId: permissions.get("manage_roles") },
        });
      const revoke = (roleId) =>
        prisma.rolePermission.deleteMany({
          where: { roleId, permissionId: permissions.get("manage_roles") },
        });
      const rootRole = await createRole("root", names);
      const managerRole = await createRole("manager", ["manage_roles"]);
      const viewerRole = await createRole("viewer", ["manage_users"]);
      const root = await createUser("root", rootRole);
      const manager = await createUser("manager", managerRole);
      const first = await start(process.env.REDIS_URL);
      const second = await start(proxy.url);
      const roles = (instance) => instance(manager.token, "/api/roles");

      // Warm both instances, then revoke through one. The other must refuse the next request.
      assert.equal(await roles(first), 200);
      assert.equal(await roles(second), 200);
      const assign = (instance, names) =>
        instance(root.token, `/api/roles/${managerRole}/permissions`, "POST", {
          permissionIds: names.map((name) => permissions.get(name)),
        });
      assert.equal(await assign(first, ["manage_users"]), 200);
      assert.equal(await roles(second), 403);
      assert.equal(await roles(first), 403);
      assert.equal(await assign(second, ["manage_roles"]), 200);
      assert.equal(await roles(first), 200);

      // A role change applies to the next request on the other instance.
      const move = (roleId) =>
        first(root.token, `/api/users/${manager.id}`, "PATCH", { roleId });
      assert.equal(await roles(second), 200);
      assert.equal(await move(viewerRole), 200);
      assert.equal(await roles(second), 403);
      assert.equal(await move(managerRole), 200);
      assert.equal(await roles(second), 200);

      // A change made behind the API proves the cache is used, that live endpoints
      // ignore it, and that the lifetime bounds stale access.
      await revoke(managerRole);
      assert.equal(await roles(second), 200, "expected a cached answer");
      assert.equal(
        await second(manager.token, "/api/roles", "POST", {
          name: `denied_${suffix}`,
        }),
        403,
        "a live endpoint used cached access",
      );
      await delay(LIFETIME_SECONDS * 1000 + 500);
      assert.equal(await roles(second), 403);
      await grant(managerRole);
      await delay(LIFETIME_SECONDS * 1000 + 500);
      assert.equal(await roles(first), 200);
      assert.equal(await roles(second), 200);

      // Without Redis the second instance reads the database and stays responsive.
      proxy.cut();
      await delay(100);
      assert.equal(await roles(second), 200);
      await revoke(managerRole);
      const started = Date.now();
      for (let i = 0; i < 10; i++) assert.equal(await roles(second), 403);
      assert.ok(Date.now() - started < 5000, "the outage slowed every request");

      // It cannot clear the shared cache, so the other instance is stale only until expiry.
      await grant(managerRole);
      await delay(LIFETIME_SECONDS * 1000 + 500);
      assert.equal(await roles(first), 200);
      assert.equal(await assign(second, ["manage_users"]), 200);
      await delay(LIFETIME_SECONDS * 1000 + 500);
      assert.equal(await roles(first), 403);

      // Deleting a user ends access everywhere, including on the recovered instance.
      proxy.restore();
      await delay(3000);
      assert.equal(await assign(first, ["manage_roles"]), 200);
      assert.equal(await roles(first), 200);
      assert.equal(await roles(second), 200);
      assert.equal(
        await first(root.token, `/api/users/${manager.id}`, "DELETE"),
        204,
      );
      assert.equal(await roles(second), 401);
      assert.equal(await roles(first), 401);
    } finally {
      for (const child of children) {
        if (child.exitCode === null) {
          child.kill();
          await once(child, "exit");
        }
      }
      await proxy.close();
      await prisma.user.deleteMany({ where: { id: { in: ids.users } } });
      await prisma.role.deleteMany({ where: { id: { in: ids.roles } } });
      await prisma.$disconnect();
    }
  },
);
// @feature:redis && rbac:end
