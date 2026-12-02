import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const cwd = fileURLToPath(new URL("..", import.meta.url));
function startup(provider, userLength, databaseLength, policy = "{}") {
  return spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      'const {endpointRegistry,endpointPolicy}=await import("./dist/core/http/endpoint-registry.js"); for(const id of Object.keys(endpointRegistry))endpointPolicy(id);',
    ],
    {
      cwd,
      encoding: "utf8",
      windowsHide: true,
      env: {
        ...process.env,
        NODE_ENV: "test",
        DB_PROVIDER: provider,
        DATABASE_URL: `${provider}://${"u".repeat(userLength)}:fixture@localhost:5432/${"d".repeat(databaseLength)}`,
        JWT_SECRET: "identifier_fixture_secret_0123456789abcdef",
        SMTP_ENABLED: "false",
        CACHE_ENABLED: "false",
        RATE_LIMIT_STORE: "memory",
        ENDPOINT_POLICIES_JSON: policy,
      },
    },
  );
}
test("provider username and database limits are independent", () => {
  for (const provider of ["mysql", "postgresql"]) {
    const users = provider === "mysql" ? 32 : 63,
      databases = provider === "mysql" ? 64 : 63;
    assert.equal(startup(provider, users, databases).status, 0);
    assert.notEqual(startup(provider, users + 1, databases).status, 0);
    assert.notEqual(startup(provider, users, databases + 1).status, 0);
  }
});
// @feature:auth && audit:start
test("startup rejects unsupported audit capabilities and required GET", () => {
  for (const policy of [
    '{"user.get":{"audit":"required"}}',
    '{"unknown.endpoint":{"audit":"optional"}}',
  ]) {
    assert.notEqual(startup("postgresql", 10, 10, policy).status, 0);
  }
  assert.equal(
    startup(
      "postgresql",
      10,
      10,
      '{"auth.refresh":{"audit":"required"},"auth.logout":{"audit":"required"}}',
    ).status,
    0,
  );
});
// @feature:auth && audit:end

// @feature:auth:start
function sessionStartup(idle, absolute) {
  return spawnSync(
    process.execPath,
    ["--input-type=module", "-e", 'await import("./dist/config/env.js");'],
    {
      cwd,
      encoding: "utf8",
      windowsHide: true,
      env: {
        ...process.env,
        NODE_ENV: "test",
        DB_PROVIDER: "postgresql",
        DATABASE_URL: "postgresql://fixture:fixture@localhost:5432/fixture",
        JWT_SECRET: "identifier_fixture_secret_0123456789abcdef",
        ...(idle === undefined ? {} : { REFRESH_TOKEN_IDLE_DAYS: idle }),
        ...(absolute === undefined
          ? {}
          : { REFRESH_TOKEN_ABSOLUTE_DAYS: absolute }),
      },
    },
  );
}
test("refresh lifetimes are configurable and validated at startup", () => {
  assert.equal(sessionStartup().status, 0);
  assert.equal(sessionStartup("7", "14").status, 0);
  for (const [idle, absolute] of [
    ["0", "90"],
    ["30", "0"],
    ["31", "30"],
  ])
    assert.notEqual(sessionStartup(idle, absolute).status, 0);
});

test("refresh cookie maxAge derives from REFRESH_TOKEN_IDLE_DAYS and production requires secure cookies", () => {
  const maxAgeRun = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `const { issueTokens, refreshCookieMaxAgeMs } = await import("./dist/core/http/refresh-cookie.js");
       let captured;
       const res = { cookie: (_name, _val, opts) => { captured = opts; } };
       issueTokens(res, { token: "t", refreshToken: "r" });
       if (refreshCookieMaxAgeMs() !== 7 * 86_400_000 || captured?.maxAge !== 7 * 86_400_000) process.exit(2);`,
    ],
    {
      cwd,
      encoding: "utf8",
      windowsHide: true,
      env: {
        ...process.env,
        NODE_ENV: "test",
        DB_PROVIDER: "postgresql",
        DATABASE_URL: "postgresql://fixture:fixture@localhost:5432/fixture",
        JWT_SECRET: "identifier_fixture_secret_0123456789abcdef",
        REFRESH_TOKEN_TRANSPORT: "cookie",
        REFRESH_TOKEN_IDLE_DAYS: "7",
        REFRESH_TOKEN_ABSOLUTE_DAYS: "14",
      },
    },
  );
  assert.equal(maxAgeRun.status, 0, maxAgeRun.stderr);

  const prodInsecureCookie = spawnSync(
    process.execPath,
    ["--input-type=module", "-e", 'await import("./dist/config/env.js");'],
    {
      cwd,
      encoding: "utf8",
      windowsHide: true,
      env: {
        ...process.env,
        NODE_ENV: "production",
        CORS_ORIGINS: "https://app.example.test",
        DB_PROVIDER: "postgresql",
        DATABASE_URL: "postgresql://fixture:fixture@localhost:5432/fixture",
        JWT_SECRET: "prod_fixture_secret_0123456789abcdef012345",
        REFRESH_COOKIE_SECURE: "false",
      },
    },
  );
  assert.notEqual(prodInsecureCookie.status, 0);
  assert.match(prodInsecureCookie.stderr, /REFRESH_COOKIE_SECURE/);
});
// @feature:auth:end
