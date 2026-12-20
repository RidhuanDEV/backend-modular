import "reflect-metadata";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import request from "supertest";
import type { INestApplication } from "@nestjs/common";
import { PrismaService } from "../platform/database/prisma.service";
import { RedisService } from "../platform/redis/redis.service";

let first: INestApplication;
let second: INestApplication;
before(async () => {
  process.env.RATE_LIMIT_STORE = "redis";
  process.env.CACHE_ENABLED = "true";
  process.env.REDIS_URL ??= "redis://127.0.0.1:6379";
  process.env.REDIS_NAMESPACE = `integration-${randomUUID()}`;
  process.env.TRUST_PROXY_HOPS = "1";
  process.env.RATE_LIMIT_AUTH_MAX = "2";
  const { createApp } = await import("../main");
  first = await createApp();
  second = await createApp();
});
after(async () => {
  if (first) await first.close();
  if (second) await second.close();
});

// @feature:rbac:start
test(
  "access changes reach the other instance on the next request",
  { timeout: 30000 },
  async () => {
    const prisma = first.get(PrismaService);
    const suffix = randomUUID();
    const email = `access-${suffix}@example.test`;
    const password = "Strong-password-123";
    const address = "198.51.100.250";
    const login = async (credentials: object): Promise<string> => {
      const response = await request(first.getHttpServer())
        .post("/api/auth/login")
        .set("X-Forwarded-For", address)
        .send(credentials);
      assert.equal(response.status, 200);
      return (response.body as { data: { token: string } }).data.token;
    };
    const root = await login({
      email: process.env.ADMIN_EMAIL,
      password: process.env.ADMIN_PASSWORD,
    });
    const call = (
      app: INestApplication,
      token: string,
      method: "get" | "post" | "patch" | "delete",
      path: string,
      body?: object,
    ) =>
      request(app.getHttpServer())
        [method](path)
        .set("Authorization", `Bearer ${token}`)
        .send(body);
    const granted = await prisma.permission.findUniqueOrThrow({
      where: { name: "manage_roles" },
    });
    const other = await prisma.permission.findUniqueOrThrow({
      where: { name: "manage_permissions" },
    });
    const role = await prisma.role.create({
      data: {
        name: `access_${suffix}`,
        permissions: { create: { permissionId: granted.id } },
      },
    });
    const user = await call(first, root, "post", "/api/users", {
      email,
      password,
      roleId: role.id,
    });
    assert.equal(user.status, 201);
    const { id } = (user.body as { data: { id: string } }).data;
    const token = await login({ email, password });
    const roles = async (app: INestApplication) =>
      (await call(app, token, "get", "/api/roles")).status;
    const assign = async (permissionId: string) =>
      (
        await call(first, root, "post", `/api/roles/${role.id}/permissions`, {
          permissionIds: [permissionId],
        })
      ).status;
    try {
      assert.equal(await roles(first), 200);
      assert.equal(await roles(second), 200);
      assert.equal(await assign(other.id), 200);
      assert.equal(await roles(second), 403);
      assert.equal(await assign(granted.id), 200);
      assert.equal(await roles(second), 200);

      // A change behind the API shows that reads are cached and live endpoints are not.
      await prisma.rolePermission.deleteMany({ where: { roleId: role.id } });
      assert.equal(await roles(second), 200);
      const denied = await call(second, token, "post", "/api/roles", {
        name: `denied_${suffix}`,
      });
      assert.equal(denied.status, 403);
      assert.equal(await assign(granted.id), 200);

      assert.equal(await roles(second), 200);
      const removed = await call(first, root, "delete", `/api/users/${id}`);
      assert.equal(removed.status, 204);
      assert.equal(await roles(second), 401);
    } finally {
      await prisma.user.deleteMany({ where: { id } });
      await prisma.role.deleteMany({ where: { id: role.id } });
    }
  },
);
// @feature:rbac:end

test("Redis shares auth quota across instances and fails closed", async () => {
  const ip = "198.51.100.241";
  const send = (app: INestApplication) =>
    request(app.getHttpServer())
      .post("/api/auth/login")
      .set("X-Forwarded-For", ip)
      .send({ email: "invalid", password: "x" });
  assert.equal((await send(first)).status, 400);
  assert.equal((await send(second)).status, 400);
  assert.equal((await send(first)).status, 429);
  const login = await request(second.getHttpServer())
    .post("/api/auth/login")
    .set("X-Forwarded-For", "198.51.100.243")
    .send({
      email: process.env.ADMIN_EMAIL,
      password: process.env.ADMIN_PASSWORD,
    });
  assert.equal(login.status, 200);
  const token = (login.body as { data: { token: string } }).data.token;
  const redis = second.get(RedisService);
  assert.equal(await redis.ping(), true);
  redis.getClient()?.disconnect();
  const separateIp = "198.51.100.242";
  const unavailable = await request(second.getHttpServer())
    .post("/api/auth/login")
    .set("X-Forwarded-For", separateIp)
    .send({ email: "invalid", password: "x" });
  assert.equal(unavailable.status, 503);
  const publicRequest = await request(second.getHttpServer())
    .get("/docs/specs/auth.json")
    .set("X-Forwarded-For", separateIp);
  assert.equal(publicRequest.status, 200);
  const cachedReadFallback = await request(second.getHttpServer())
    .get("/api/users")
    .set("Authorization", `Bearer ${token}`)
    .set("X-Forwarded-For", separateIp);
  assert.equal(cachedReadFallback.status, 200);
  assert.equal(
    (await request(second.getHttpServer()).get("/ready")).status,
    503,
  );
});
