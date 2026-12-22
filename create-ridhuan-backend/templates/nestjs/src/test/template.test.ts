import "reflect-metadata";
import "dotenv/config";
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import request from "supertest";
import type { INestApplication } from "@nestjs/common";
// @feature:auth || audit || redis || uploads || notifications || email-worker:start
import { ConfigService } from "@nestjs/config";
import type { AppConfig } from "../config/env.validation";
// @feature:auth || audit || redis || uploads || notifications || email-worker:end
import { validateEnvironment } from "../config/env.validation";
import {
  endpointRegistry,
  // @feature:auth || audit || uploads:start
  EndpointPolicyService,
  // @feature:auth || audit || uploads:end
} from "../common/endpoint/endpoint.registry";
import { TimeService } from "../platform/time/time.service";

let app: INestApplication;
before(async () => {
  process.env.DATABASE_URL =
    process.env.DB_PROVIDER === "mysql"
      ? "mysql://backend:backend@127.0.0.1:65432/backend"
      : "postgresql://backend:backend@127.0.0.1:65432/backend?schema=public";
  process.env.JWT_SECRET = "unit_test_secret_0123456789_abcdefghijklmnop";
  process.env.CORS_ORIGINS = "http://localhost:5173";
  process.env.RATE_LIMIT_STORE = "memory";
  process.env.CACHE_ENABLED = "false";
  const { createApp } = await import("../main");
  app = await createApp();
});
after(async () => {
  if (app) await app.close();
});

test("production requires explicit CORS origins", () => {
  assert.throws(
    () =>
      validateEnvironment({
        NODE_ENV: "production",
        DATABASE_URL:
          "postgresql://fixture_user:fixture_password@localhost/example",
        JWT_SECRET: "local_secret_0123456789_abcdefghijklmnop",
      }),
    /CORS_ORIGINS/,
  );
});

test("provider username and database limits are independent", () => {
  for (const provider of ["mysql", "postgresql"] as const) {
    const userLimit = provider === "mysql" ? 32 : 63;
    const databaseLimit = provider === "mysql" ? 64 : 63;
    const configuration = (user: number, database: number) => ({
      NODE_ENV: "test",
      DB_PROVIDER: provider,
      DATABASE_URL: `${provider}://${"u".repeat(user)}:fixture@localhost:5432/${"d".repeat(database)}`,
      JWT_SECRET: "identifier_fixture_secret_0123456789abcdef",
    });
    assert.doesNotThrow(() =>
      validateEnvironment(configuration(userLimit, databaseLimit)),
    );
    assert.throws(
      () => validateEnvironment(configuration(userLimit + 1, databaseLimit)),
      /username/,
    );
    assert.throws(
      () => validateEnvironment(configuration(userLimit, databaseLimit + 1)),
      /database/,
    );
  }
});

// @feature:auth && audit:start
test("registry rejects missing audit producers and accepts auth transactions", () => {
  const policy = (raw: string) =>
    new EndpointPolicyService(
      new ConfigService<AppConfig, true>(
        validateEnvironment({
          DATABASE_URL:
            "postgresql://fixture_user:fixture_password@localhost/fixture_db",
          JWT_SECRET: "identifier_fixture_secret_0123456789abcdef",
          ENDPOINT_POLICIES_JSON: raw,
        }),
      ),
    );
  assert.throws(() => policy('{"user.get":{"audit":"required"}}'), /producer/);
  assert.throws(() => policy('{"docs.spec":{"audit":"optional"}}'), /producer/);
  assert.doesNotThrow(() =>
    policy(
      '{"auth.refresh":{"audit":"required"},"auth.logout":{"audit":"required"}}',
    ),
  );
});
// @feature:auth && audit:end

// @feature:redis:start
test("every endpoint that changes access reads it from the database", () => {
  for (const [id, endpoint] of Object.entries(endpointRegistry))
    if (
      ["user", "roles", "permissions"].includes(endpoint.module) &&
      endpoint.method !== "GET"
    )
      assert.equal("live" in endpoint && endpoint.live, true, id);
});

test("Redis namespace is explicit and safe for shared servers", () => {
  assert.throws(
    () =>
      validateEnvironment({
        DATABASE_URL:
          "postgresql://fixture_user:fixture_password@localhost/example",
        JWT_SECRET: "local_secret_0123456789_abcdefghijklmnop",
        REDIS_NAMESPACE: "other project:",
      }),
    /REDIS_NAMESPACE/,
  );
});
// @feature:redis:end

// @feature:email-worker:start
test("SMTP supports explicit TLS and validates enabled credentials", () => {
  const base = {
    DATABASE_URL:
      "postgresql://fixture_user:fixture_password@localhost/example",
    JWT_SECRET: "local_secret_0123456789_abcdefghijklmnop",
  };
  assert.equal(
    validateEnvironment({ ...base, SMTP_SECURE: "true" }).SMTP_SECURE,
    true,
  );
  assert.equal(validateEnvironment(base).SMTP_SECURE, false);
  assert.throws(
    () => validateEnvironment({ ...base, SMTP_ENABLED: "true" }),
    /SMTP/,
  );
  assert.throws(
    () =>
      validateEnvironment({
        ...base,
        SMTP_ENABLED: "true",
        SMTP_HOST: "mail.example.com",
        SMTP_FROM: "sender@example.com",
        SMTP_USER: "user",
      }),
    /SMTP/,
  );
  assert.throws(
    () => validateEnvironment({ ...base, SMTP_PORT: "65536" }),
    /SMTP/,
  );
});
// @feature:email-worker:end

test("UTC and IANA time zones represent the same instant", () => {
  const time = new TimeService();
  const instant = time.parseInstant("2026-09-29T00:00:00Z");
  assert.equal(time.isoUtc(instant), "2026-09-29T00:00:00.000Z");
  assert.match(time.formatInZone(instant, "Asia/Jakarta"), /07:00:00/);
  assert.match(time.formatInZone(instant, "Asia/Makassar"), /08:00:00/);
  assert.match(time.formatInZone(instant, "Asia/Jayapura"), /09:00:00/);
  assert.match(
    time.formatInZone(new Date("2026-01-15T12:00:00Z"), "America/New_York"),
    /07:00:00/,
  );
  assert.match(
    time.formatInZone(new Date("2026-07-15T12:00:00Z"), "America/New_York"),
    /08:00:00/,
  );
  assert.throws(() => time.parseInstant("2026-09-29T00:00:00"));
  for (const value of [
    "2025-02-29T12:00:00Z",
    "2024-02-30T12:00:00+07:00",
    "2024-04-31T12:00:00-03:00",
    "2024-01-01T24:00:00Z",
    "2024-13-01T00:00:00Z",
    "2024-01-01T00:00:00+07:60",
  ]) {
    assert.throws(() => time.parseInstant(value), {
      message: "Invalid instant",
    });
  }
  for (const [value, expected] of [
    ["2024-02-29T02:00:00+07:00", "2024-02-28T19:00:00.000Z"],
    ["2000-02-29T23:30:00-03:00", "2000-03-01T02:30:00.000Z"],
    ["0004-02-29T00:00:00Z", "0004-02-29T00:00:00.000Z"],
  ]) {
    if (value === undefined) throw new Error("Missing test input");
    assert.equal(time.isoUtc(time.parseInstant(value)), expected);
  }
  assert.throws(() => time.formatInZone(instant, "Mars/Olympus"));
});

test("liveness stays up and readiness fails when database is unavailable", async () => {
  const live = await request(app.getHttpServer()).get("/live");
  const ready = await request(app.getHttpServer()).get("/ready");
  assert.equal(live.status, 200);
  assert.equal(ready.status, 503);
});

test("OpenAPI operations match all endpoint registry IDs", async () => {
  const response = await request(app.getHttpServer()).get("/docs/openapi.json");
  assert.equal(response.status, 200);
  const document: unknown = response.body;
  assert.ok(document && typeof document === "object" && "paths" in document);
  const pathsValue: unknown = document.paths;
  assert.ok(pathsValue && typeof pathsValue === "object");
  const operations: string[] = [];
  for (const pathItem of Object.values(pathsValue)) {
    if (!pathItem || typeof pathItem !== "object") continue;
    for (const entry of Object.values(pathItem)) {
      if (
        entry &&
        typeof entry === "object" &&
        "operationId" in entry &&
        typeof entry.operationId === "string"
      ) {
        operations.push(entry.operationId);
      }
    }
  }
  assert.equal(operations.length, Object.keys(endpointRegistry).length);
  assert.equal(new Set(operations).size, operations.length);
});

test("CORS only returns header for allowed origins", async () => {
  const allowed = await request(app.getHttpServer())
    .get("/live")
    .set("Origin", "http://localhost:5173");
  const denied = await request(app.getHttpServer())
    .get("/live")
    .set("Origin", "https://unlisted.example");
  const noOrigin = await request(app.getHttpServer()).get("/live");
  assert.equal(
    allowed.headers["access-control-allow-origin"],
    "http://localhost:5173",
  );
  assert.equal(denied.headers["access-control-allow-origin"], undefined);
  assert.equal(noOrigin.status, 200);
});

// @feature:auth:start
test("auth boundary rejects unknown request fields and missing bearer token", async () => {
  const bad = await request(app.getHttpServer())
    .post("/api/auth/login")
    .send({ email: "bad", password: "x", extra: true });
  const me = await request(app.getHttpServer()).get("/api/auth/me");
  assert.equal(bad.status, 400);
  assert.equal(me.status, 401);
});

test("passwords beyond bcrypt's 72-byte limit are rejected before hashing", async () => {
  const response = await request(app.getHttpServer())
    .post("/api/auth/register")
    .send({ email: "long@example.com", password: "é".repeat(37) });
  assert.equal(response.status, 400);
});
// @feature:auth:end

test("expected Prisma and body-parser failures are not reported as 500", async () => {
  const { HttpExceptionFilter } =
    await import("../common/http/http-exception.filter");
  const { ExecutionContextHost } =
    await import("@nestjs/core/helpers/execution-context-host");
  const { Prisma } = await import("../generated/prisma/client");
  const captured: { status?: number; challenge?: string } = {};
  const response = {
    setHeader(name: string, value: string) {
      if (name === "WWW-Authenticate") captured.challenge = value;
    },
    status(code: number) {
      captured.status = code;
      return this;
    },
    json() {
      return this;
    },
  };
  const host = new ExecutionContextHost([{}, response]);
  const filter = new HttpExceptionFilter();
  filter.catch(
    new Prisma.PrismaClientKnownRequestError("duplicate", {
      code: "P2002",
      clientVersion: "test",
    }),
    host,
  );
  assert.equal(captured.status, 409);
  filter.catch(
    Object.assign(new SyntaxError("Unexpected token"), {
      status: 400,
      type: "entity.parse.failed",
    }),
    host,
  );
  assert.equal(captured.status, 400);
  filter.catch(
    new Prisma.PrismaClientKnownRequestError("Can't reach database server", {
      code: "P1001",
      clientVersion: "test",
    }),
    host,
  );
  assert.equal(captured.status, 503);
  const { UnauthorizedException } = await import("@nestjs/common");
  filter.catch(new UnauthorizedException(), host);
  assert.equal(captured.status, 401);
  assert.equal(captured.challenge, "Bearer");
});

test("unexpected failures log the stack server-side without exposing it", async () => {
  const { HttpExceptionFilter } =
    await import("../common/http/http-exception.filter");
  const { ExecutionContextHost } =
    await import("@nestjs/core/helpers/execution-context-host");
  const { Logger } = await import("@nestjs/common");
  const captured: { status?: number; body?: unknown } = {};
  const response = {
    status(code: number) {
      captured.status = code;
      return this;
    },
    json(body: unknown) {
      captured.body = body;
      return this;
    },
  };
  const host = new ExecutionContextHost([{}, response]);
  const logged: unknown[][] = [];
  const original = Logger.prototype.error;
  Logger.prototype.error = function (...args: unknown[]) {
    logged.push(args);
  };
  try {
    const failure = new TypeError("boom");
    new HttpExceptionFilter().catch(failure, host);
    assert.equal(captured.status, 500);
    assert.deepEqual(captured.body, {
      success: false,
      message: "Internal server error",
      errors: [],
    });
    assert.equal(logged.length, 1);
    assert.equal(logged[0]?.[1], failure.stack);
  } finally {
    Logger.prototype.error = original;
  }
});

// @feature:auth:start
test("refresh lifetimes default to 30 idle / 90 absolute and are validated", () => {
  const base = {
    DATABASE_URL:
      "postgresql://fixture_user:fixture_password@localhost/example",
    JWT_SECRET: "local_secret_0123456789_abcdefghijklmnop",
  };
  const defaults = validateEnvironment(base);
  assert.equal(defaults.REFRESH_TOKEN_IDLE_DAYS, 30);
  assert.equal(defaults.REFRESH_TOKEN_ABSOLUTE_DAYS, 90);
  const custom = validateEnvironment({
    ...base,
    REFRESH_TOKEN_IDLE_DAYS: "7",
    REFRESH_TOKEN_ABSOLUTE_DAYS: "14",
  });
  assert.equal(custom.REFRESH_TOKEN_IDLE_DAYS, 7);
  assert.equal(custom.REFRESH_TOKEN_ABSOLUTE_DAYS, 14);
  for (const [idle, absolute] of [
    ["0", "90"],
    ["30", "0"],
    ["31", "30"],
  ] as const)
    assert.throws(() =>
      validateEnvironment({
        ...base,
        REFRESH_TOKEN_IDLE_DAYS: idle,
        REFRESH_TOKEN_ABSOLUTE_DAYS: absolute,
      }),
    );
});
// @feature:auth:end

type JsonRecord = Record<string, unknown>;
function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function child(value: unknown, ...keys: string[]): unknown {
  let current = value;
  for (const key of keys)
    current = isRecord(current) ? current[key] : undefined;
  return current;
}

test("OpenAPI documents error responses and optional defaulted query parameters", async () => {
  const response = await request(app.getHttpServer()).get("/docs/openapi.json");
  const document: unknown = response.body;
  assert.ok(
    isRecord(child(document, "components", "schemas", "ErrorResponse")),
  );
  const paths = child(document, "paths");
  assert.ok(isRecord(paths));
  for (const [path, item] of Object.entries(paths)) {
    if (!isRecord(item)) continue;
    for (const [method, operation] of Object.entries(item)) {
      const responses = child(operation, "responses");
      assert.ok(isRecord(responses), `${method} ${path}`);
      for (const code of ["429", "500"])
        assert.ok(responses[code], `${method} ${path} lacks ${code}`);
      for (const [code, error] of Object.entries(responses))
        if (Number(code) >= 400)
          assert.equal(
            child(error, "content", "application/json", "schema", "$ref"),
            "#/components/schemas/ErrorResponse",
            `${method} ${path} ${code}`,
          );
      const parameters = child(operation, "parameters");
      for (const parameter of Array.isArray(parameters) ? parameters : [])
        if (
          child(parameter, "in") === "query" &&
          child(parameter, "schema", "default") !== undefined
        )
          assert.equal(
            child(parameter, "required"),
            false,
            `${path} ${String(child(parameter, "name"))}`,
          );
    }
  }
  // Query parameters come from the Swagger CLI plugin, which only runs in nest build.
  // @feature:auth:start
  const users = child(paths, "/api/users", "get", "responses");
  // @feature:rbac:start
  for (const code of ["401", "403"]) assert.ok(child(users, code), code);
  // @feature:rbac:else
  assert.ok(child(users, "401"), "401");
  // @feature:rbac:end
  for (const code of ["400", "404"])
    assert.ok(child(paths, "/api/users/{id}", "get", "responses", code), code);
  // @feature:auth:end
  assert.ok(child(paths, "/ready", "get", "responses", "503"));
  assert.equal(child(paths, "/live", "get", "responses", "401"), undefined);
  // @feature:auth:start
  assert.equal(
    child(paths, "/api/auth/login", "post", "responses", "403"),
    undefined,
  );
  // @feature:auth:end
});

// @feature:auth:start
test("OpenAPI documents the refresh token cookie transport", async () => {
  const response = await request(app.getHttpServer()).get("/docs/openapi.json");
  const paths = child(response.body, "paths");
  for (const path of [
    "/api/auth/login",
    "/api/auth/refresh",
    "/api/auth/logout",
  ]) {
    const operation = child(paths, path, "post");
    const description = child(operation, "description");
    assert.ok(
      typeof description === "string" &&
        description.includes("REFRESH_TOKEN_TRANSPORT"),
      path,
    );
    const responses = child(operation, "responses");
    assert.ok(isRecord(responses));
    const success = Object.entries(responses).find(
      ([code]) => Number(code) < 300,
    );
    assert.ok(child(success?.[1], "headers", "Set-Cookie"), path);
    const parameters = child(operation, "parameters");
    const header = (Array.isArray(parameters) ? parameters : []).find(
      (parameter) => child(parameter, "name") === "X-Requested-With",
    );
    if (path === "/api/auth/login") assert.equal(header, undefined);
    else {
      assert.equal(child(header, "in"), "header");
      assert.equal(child(header, "required"), false);
      for (const code of ["400", "403"])
        assert.ok(responses[code], `${path} ${code}`);
    }
  }
});
// @feature:auth:end

// @feature:uploads && rbac && audit && redis:start
test("UploadsService denies cached upload reads after admin demotion and sanitizes originalName", async () => {
  const { UploadsService, sanitizeOriginalName } =
    await import("../modules/uploads/uploads.service");
  const { NotFoundException } = await import("@nestjs/common");

  assert.equal(sanitizeOriginalName("../../etc/passwd"), "passwd");
  assert.equal(sanitizeOriginalName("dir\\sub\\report\r\n.pdf"), "report.pdf");
  assert.equal(sanitizeOriginalName("../.."), "upload");
  assert.equal(sanitizeOriginalName("\u0000"), "upload");
  assert.equal(sanitizeOriginalName("invoice-2026.png"), "invoice-2026.png");

  const cacheStore = new Map<string, unknown>();
  let actorRoleName = "admin";
  const uploadRecord = {
    id: "00000000-0000-4000-8000-000000000099",
    originalName: "doc.pdf",
    mimeType: "application/pdf",
    size: 128,
    storage: "local",
    status: "ACTIVE",
    uploaderId: "uploader-user-id",
    createdAt: new Date("2026-01-01T00:00:00Z"),
  };
  const fakeConfig = new ConfigService<AppConfig, true>(
    validateEnvironment({
      DATABASE_URL:
        "postgresql://fixture_user:fixture_password@localhost/fixture_db",
      JWT_SECRET: "identifier_fixture_secret_0123456789abcdef",
    }),
  );
  const fakePrisma = {
    storedFile: {
      findUnique: async () => uploadRecord,
    },
    role: {
      findUnique: async () => ({ name: actorRoleName }),
    },
  };
  const { Test } = await import("@nestjs/testing");
  const { AuditService } = await import("../common/audit/audit.service");
  const { CacheService } = await import("../common/cache/cache.service");
  const { PrismaService } = await import("../platform/database/prisma.service");
  const { StorageService } =
    await import("../platform/storage/storage.service");
  const fakeCache = {
    get: async (key: string): Promise<unknown> => cacheStore.get(key),
    set: async (key: string, value: unknown): Promise<void> => {
      cacheStore.set(key, value);
    },
  };
  const policy = new EndpointPolicyService(fakeConfig);
  const moduleRef = await Test.createTestingModule({
    providers: [
      UploadsService,
      { provide: ConfigService, useValue: fakeConfig },
      { provide: StorageService, useValue: {} },
      { provide: PrismaService, useValue: fakePrisma },
      { provide: AuditService, useValue: {} },
      { provide: EndpointPolicyService, useValue: policy },
      { provide: CacheService, useValue: fakeCache },
    ],
  }).compile();
  const service = moduleRef.get(UploadsService);
  const actor = {
    id: "other-user-id",
    email: "admin@example.com",
    roleId: "role-id",
    permissions: ["manage_uploads"],
  };

  // While root, actor can read another user's upload (which warms cache).
  const first = await service.get(uploadRecord.id, actor);
  assert.equal(first.id, uploadRecord.id);
  assert.equal(cacheStore.size, 1);

  // After demotion from root, cached upload must NOT bypass live authorization.
  actorRoleName = "user";
  await assert.rejects(
    () => service.get(uploadRecord.id, actor),
    NotFoundException,
  );
});
// @feature:uploads && rbac && audit && redis:end

// @feature:notifications && email-worker:start
test("Notification DTO and MailService reject CR/LF/NUL headers and block external non-prod SMTP", async () => {
  const { plainToInstance } = await import("class-transformer");
  const { validateSync } = await import("class-validator");
  const { CreateNotificationDto } =
    await import("../modules/notifications/dto/notification.dto");
  const { MailService } = await import("../platform/mail/mail.service");

  for (const title of [
    "Hello\r\nBcc: spy@example.com",
    "Line1\nLine2",
    "Null\0",
  ]) {
    const dto = plainToInstance(CreateNotificationDto, {
      recipientId: "00000000-0000-4000-8000-000000000001",
      title,
      body: "Body",
    });
    const errors = validateSync(dto);
    assert.ok(
      errors.length > 0,
      `expected rejection for title: ${JSON.stringify(title)}`,
    );
  }

  const mailConfig = new ConfigService<AppConfig, true>(
    validateEnvironment({
      NODE_ENV: "development",
      DATABASE_URL:
        "postgresql://fixture_user:fixture_password@localhost/fixture_db",
      JWT_SECRET: "identifier_fixture_secret_0123456789abcdef",
      SMTP_ENABLED: "true",
      SMTP_HOST: "smtp.sendgrid.net",
      SMTP_FROM: "noreply@example.com",
    }),
  );
  const mail = new MailService(mailConfig);

  await assert.rejects(
    () =>
      mail.send({
        to: "user@example.com",
        subject: "Injected\r\nBcc: evil@example.com",
        text: "body",
      }),
    /Unsafe email header/,
  );

  await assert.rejects(
    () =>
      mail.send({
        to: "real@customer.com",
        subject: "Hello",
        text: "body",
      }),
    /Blocked non-production email/,
  );
});
// @feature:notifications && email-worker:end

test("env validation guards malformed DATABASE_URL, UPLOAD_MAX_BYTES ceiling, prod cookie security, and dynamic maxAge", async () => {
  // @feature:auth:start
  const { RefreshCookie } = await import("../common/http/refresh-cookie");
  // @feature:auth:end
  const { redactLogValue } =
    await import("../common/observability/json-logger.service");

  assert.throws(
    () =>
      validateEnvironment({
        DATABASE_URL: "not-a-url",
        JWT_SECRET: "identifier_fixture_secret_0123456789abcdef",
      }),
    /DATABASE_URL/,
  );
  // @feature:uploads:start
  assert.throws(
    () =>
      validateEnvironment({
        DATABASE_URL:
          "postgresql://fixture_user:fixture_password@localhost/fixture_db",
        JWT_SECRET: "identifier_fixture_secret_0123456789abcdef",
        UPLOAD_MAX_BYTES: "200000000",
      }),
    /UPLOAD_MAX_BYTES/,
  );
  // @feature:uploads:end
  // @feature:auth:start
  assert.throws(
    () =>
      validateEnvironment({
        NODE_ENV: "production",
        CORS_ORIGINS: "https://app.example.test",
        DATABASE_URL:
          "postgresql://fixture_user:fixture_password@localhost/fixture_db",
        JWT_SECRET: "prod_fixture_secret_0123456789abcdef012345",
        REFRESH_COOKIE_SECURE: "false",
      }),
    /REFRESH_COOKIE_SECURE/,
  );

  const cookie = new RefreshCookie({
    REFRESH_TOKEN_TRANSPORT: "cookie",
    REFRESH_TOKEN_IDLE_DAYS: 7,
    REFRESH_COOKIE_NAME: "refresh_token",
    REFRESH_COOKIE_SAMESITE: "lax",
    REFRESH_COOKIE_SECURE: true,
  });
  let capturedOptions: { maxAge?: number | undefined } | undefined;
  const fakeRes = {
    cookie(
      _name: string,
      _val: string,
      opts?: { maxAge?: number | undefined },
    ) {
      capturedOptions = opts;
      return this;
    },
  };
  cookie.issue(fakeRes, { token: "t", refreshToken: "r" });
  assert.equal(capturedOptions?.maxAge, 7 * 86_400_000);
  // @feature:auth:end

  const redacted = redactLogValue({
    authorization: "Bearer secret-jwt",
    nested: { password: "pw", token: "tok", safe: "ok" },
    note: "Header Bearer abc.def.ghi",
  });
  assert.equal(child(redacted, "authorization"), "[REDACTED]");
  assert.equal(child(redacted, "nested", "password"), "[REDACTED]");
  assert.equal(child(redacted, "nested", "token"), "[REDACTED]");
  assert.equal(child(redacted, "nested", "safe"), "ok");
  assert.equal(child(redacted, "note"), "Header Bearer [REDACTED]");
});
