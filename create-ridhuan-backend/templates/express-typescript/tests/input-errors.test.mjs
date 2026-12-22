import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_URL =
  process.env.DB_PROVIDER === "mysql"
    ? "mysql://test:test@127.0.0.1:3306/test"
    : "postgresql://test:test@localhost:5432/test";
process.env.JWT_SECRET = "test_secret_at_least_32_characters_long";
process.env.CACHE_ENABLED = "false";
process.env.RATE_LIMIT_STORE = "memory";

function captureResponse() {
  const response = { statusCode: 200, body: undefined, headers: {} };
  response.setHeader = (name, value) => {
    response.headers[name] = value;
  };
  response.status = (code) => {
    response.statusCode = code;
    return response;
  };
  response.json = (body) => {
    response.body = body;
    return response;
  };
  return response;
}

// @feature:auth:start
test("emails are normalized and bcrypt-truncated passwords are rejected", async () => {
  const { registerSchema, loginSchema } =
    await import("../dist/modules/auth/auth.schema.js");
  assert.equal(
    registerSchema.parse({ email: "  Admin@Example.COM ", password: "secret1" })
      .email,
    "admin@example.com",
  );
  assert.equal(
    loginSchema.parse({ email: "USER@example.com", password: "x" }).email,
    "user@example.com",
  );
  assert.equal(
    registerSchema.safeParse({
      email: "a@example.com",
      password: "é".repeat(37),
    }).success,
    false,
  );
  assert.equal(
    registerSchema.safeParse({
      email: "a@example.com",
      password: "a".repeat(72),
    }).success,
    true,
  );
});

test("user list pagination is bounded", async () => {
  const { searchUserSchema } =
    await import("../dist/modules/user/user.schema.js");
  assert.equal(searchUserSchema.safeParse({ limit: "101" }).success, false);
  assert.equal(searchUserSchema.safeParse({ page: "0" }).success, false);
  assert.deepEqual(searchUserSchema.parse({}), { page: 1, limit: 10 });
});
// @feature:auth:end

test("expected client failures are not reported as 500", async () => {
  const { Prisma } = await import("@prisma/client");
  const { errorMiddleware } =
    await import("../dist/core/middleware/error.middleware.js");
  const request = { requestId: "r", path: "/api/users", method: "POST" };

  const duplicate = captureResponse();
  errorMiddleware(
    new Prisma.PrismaClientKnownRequestError("duplicate", {
      code: "P2002",
      clientVersion: "test",
    }),
    request,
    duplicate,
    () => {},
  );
  assert.equal(duplicate.statusCode, 409);

  const malformed = captureResponse();
  const parseError = Object.assign(new SyntaxError("Unexpected token"), {
    status: 400,
    type: "entity.parse.failed",
  });
  errorMiddleware(parseError, request, malformed, () => {});
  assert.equal(malformed.statusCode, 400);

  const unexpected = captureResponse();
  errorMiddleware(new Error("boom"), request, unexpected, () => {});
  assert.equal(unexpected.statusCode, 500);

  const outage = captureResponse();
  errorMiddleware(
    new Prisma.PrismaClientKnownRequestError("Can't reach database server", {
      code: "P1001",
      clientVersion: "test",
    }),
    request,
    outage,
    () => {},
  );
  assert.equal(outage.statusCode, 503);
  assert.deepEqual(outage.body, {
    success: false,
    message: "Service unavailable",
    errors: [],
  });

  const { HttpError } = await import("../dist/core/errors/http-error.js");
  const unauthorized = captureResponse();
  errorMiddleware(HttpError.unauthorized(), request, unauthorized, () => {});
  assert.equal(unauthorized.headers["WWW-Authenticate"], "Bearer");
});

// @feature:auth:start
test("strict schemas reject unknown fields on enabled module inputs", async () => {
  const { registerSchema, loginSchema, refreshSchema } =
    await import("../dist/modules/auth/auth.schema.js");
  const { createUserSchema, updateUserSchema, searchUserSchema } =
    await import("../dist/modules/user/user.schema.js");
  // @feature:rbac:start
  const { createRoleSchema } =
    await import("../dist/modules/roles/role.schema.js");
  const { createPermissionSchema } =
    await import("../dist/modules/permissions/permission.schema.js");
  // @feature:rbac:end
  // @feature:notifications:start
  const { createNotification } =
    await import("../dist/core/http/endpoint-registry.js");
  // @feature:notifications:end

  assert.equal(
    registerSchema.safeParse({
      email: "a@example.com",
      password: "secret1",
      roleId: "injected",
    }).success,
    false,
  );
  assert.equal(
    loginSchema.safeParse({
      email: "a@example.com",
      password: "secret1",
      extra: true,
    }).success,
    false,
  );
  assert.equal(
    refreshSchema.safeParse({ refreshToken: "tok", extra: 1 }).success,
    false,
  );
  assert.equal(
    createUserSchema.safeParse({
      email: "a@example.com",
      password: "secret1",
      // @feature:rbac:start
      roleId: "00000000-0000-4000-8000-000000000001",
      // @feature:rbac:end
      isAdmin: true,
    }).success,
    false,
  );
  assert.equal(
    updateUserSchema.safeParse({ email: "a@example.com", unexpected: 1 })
      .success,
    false,
  );
  assert.equal(
    searchUserSchema.safeParse({ page: "1", injected: "bad" }).success,
    false,
  );
  // @feature:rbac:start
  assert.equal(
    createRoleSchema.safeParse({ name: "editor", extra: true }).success,
    false,
  );
  assert.equal(
    createPermissionSchema.safeParse({ name: "read_x", extra: true }).success,
    false,
  );
  // @feature:rbac:end
  // @feature:notifications:start
  assert.equal(
    createNotification.safeParse({
      recipientId: "00000000-0000-4000-8000-000000000001",
      title: "Hello",
      body: "World",
      extra: true,
    }).success,
    false,
  );
  // @feature:notifications:end
});
// @feature:auth:end

// @feature:notifications:start
test("notification titles and email safety guard reject CR/LF/NUL and external non-prod SMTP", async () => {
  const { createNotification } =
    await import("../dist/core/http/endpoint-registry.js");
  // @feature:email-worker:start
  const { assertSafeEmailHeaders, assertNonProdEmailAllowed } =
    await import("../dist/core/jobs/email-safety.js");
  // @feature:email-worker:end

  for (const badTitle of ["Hi\r\nBcc: evil@example.com", "Hi\nThere", "Hi\0"]) {
    assert.equal(
      createNotification.safeParse({
        recipientId: "00000000-0000-4000-8000-000000000001",
        title: badTitle,
        body: "Body",
      }).success,
      false,
    );
  }

  // @feature:email-worker:start
  assert.throws(
    () =>
      assertSafeEmailHeaders({
        from: "noreply@example.com",
        to: "user@example.com",
        subject: "Test\r\nBcc: spy@example.com",
      }),
    /Unsafe email header/,
  );

  assert.throws(
    () =>
      assertNonProdEmailAllowed({
        nodeEnv: "development",
        smtpHost: "smtp.sendgrid.net",
        recipient: "real.customer@gmail.com",
        allowlist: [],
      }),
    /Blocked non-production email/,
  );

  assert.doesNotThrow(() =>
    assertNonProdEmailAllowed({
      nodeEnv: "development",
      smtpHost: "mailpit",
      recipient: "anyone@example.com",
      allowlist: [],
    }),
  );

  assert.doesNotThrow(() =>
    assertNonProdEmailAllowed({
      nodeEnv: "development",
      smtpHost: "smtp.sendgrid.net",
      recipient: "qa@internal.test",
      allowlist: ["@internal.test"],
    }),
  );
  // @feature:email-worker:end
});
// @feature:notifications:end
