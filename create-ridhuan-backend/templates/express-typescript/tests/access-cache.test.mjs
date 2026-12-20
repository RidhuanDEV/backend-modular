import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

process.env.DATABASE_URL =
  process.env.DB_PROVIDER === "mysql"
    ? "mysql://test:test@127.0.0.1:3306/test"
    : "postgresql://test:test@127.0.0.1:5432/test";
process.env.JWT_SECRET = "test_secret_at_least_32_characters_long";
process.env.CACHE_ENABLED = "false";
process.env.RATE_LIMIT_STORE = "memory";

// @feature:redis && auth:start
const { z } = await import("zod");
const { AccessEntries } = await import("../dist/core/cache/access-cache.js");
const { endpointRegistry } =
  await import("../dist/core/http/endpoint-registry.js");

function store() {
  const data = new Map();
  return {
    data,
    lifetimes: [],
    fault: undefined,
    async mget(...keys) {
      if (this.fault) return this.fault();
      return keys.map((key) => data.get(key) ?? null);
    },
    async set(key, value, _mode, seconds) {
      if (this.fault) return this.fault();
      this.lifetimes.push(seconds);
      data.set(key, value);
      return "OK";
    },
  };
}
const roles = (client, shared = true) =>
  new AccessEntries(client, "t:role", z.array(z.string()), 60, shared);
function gate() {
  const result = {};
  result.opened = new Promise((resolve) => (result.open = resolve));
  return result;
}

test(
  "a repeated check is served from the cache until it is cleared",
  { timeout: 5000 },
  async () => {
    const cache = roles(store());
    let grants = ["manage_users"];
    let loads = 0;
    const load = async () => (loads++, grants);
    assert.deepEqual(await cache.get("r1", load), ["manage_users"]);
    assert.deepEqual(await cache.get("r1", load), ["manage_users"]);
    assert.equal(loads, 1);
    grants = [];
    await cache.clear();
    assert.deepEqual(await cache.get("r1", load), []);
    assert.equal(loads, 2);
  },
);

test(
  "a slow read cannot write revoked access back after a change",
  { timeout: 5000 },
  async () => {
    const client = store();
    const [first, second] = [roles(client), roles(client)];
    const reading = gate();
    const release = gate();
    const slow = first.get("r1", async () => {
      reading.open();
      await release.opened;
      return ["manage_users"];
    });
    await reading.opened;
    await second.clear();
    release.open();
    await slow;
    assert.deepEqual(await first.get("r1", async () => []), []);
    assert.deepEqual(await second.get("r1", async () => assert.fail()), []);
  },
);

test(
  "a request after a change does not join a read that began before it",
  { timeout: 5000 },
  async () => {
    const cache = roles(store());
    const release = gate();
    const slow = cache.get("r1", async () => {
      await release.opened;
      return ["manage_users"];
    });
    await delay(5);
    await cache.clear();
    assert.deepEqual(await cache.get("r1", async () => []), []);
    release.open();
    await slow;
  },
);

test(
  "concurrent misses share one database read and a failure is not remembered",
  { timeout: 5000 },
  async () => {
    const cache = roles(store());
    let loads = 0;
    const load = async () => {
      loads++;
      await delay(10);
      if (loads === 1) throw new Error("database blip");
      return ["manage_users"];
    };
    const failed = await Promise.allSettled(
      Array.from({ length: 50 }, () => cache.get("r1", load)),
    );
    assert.ok(failed.every((result) => result.status === "rejected"));
    assert.equal(loads, 1);
    const results = await Promise.all(
      Array.from({ length: 50 }, () => cache.get("r1", load)),
    );
    assert.ok(results.every((value) => value[0] === "manage_users"));
    assert.equal(loads, 2);
  },
);

test(
  "an unavailable or hanging Redis falls back to the database and never grants",
  { timeout: 5000 },
  async () => {
    for (const fault of [
      () => Promise.reject(new Error("down")),
      () => new Promise(() => {}),
    ]) {
      const client = store();
      const cache = roles(client);
      await cache.get("r1", async () => ["manage_users"]);
      client.fault = fault;
      const started = Date.now();
      assert.deepEqual(await cache.get("r1", async () => []), []);
      for (let i = 0; i < 20; i++)
        assert.deepEqual(await cache.get("r1", async () => []), []);
      assert.ok(
        Date.now() - started < 600,
        "an outage must not slow every check",
      );
    }
  },
);

test(
  "a failed clear never throws and entries expire within the limit",
  { timeout: 5000 },
  async () => {
    const client = store();
    const cache = roles(client);
    for (let i = 0; i < 40; i++)
      await cache.get(`r${i}`, async () => ["manage_users"]);
    assert.ok(
      client.lifetimes.every((seconds) => seconds > 0 && seconds <= 60),
    );
    client.fault = () => Promise.reject(new Error("down"));
    await cache.clear();
  },
);

test(
  "missing users and damaged entries are read again",
  { timeout: 5000 },
  async () => {
    const client = store();
    const users = new AccessEntries(
      client,
      "t:user",
      z.object({ email: z.string() }),
      60,
    );
    assert.equal(await users.get("u1", async () => null), null);
    assert.equal(client.data.size, 0);
    for (const damaged of ["{", "[]", '{"marker":"","value":{"email":1}}']) {
      client.data.set("t:user:value:u1", damaged);
      assert.deepEqual(
        await users.get("u1", async () => ({ email: "a@b.c" })),
        {
          email: "a@b.c",
        },
      );
    }
  },
);

test(
  "clearing one user leaves the others cached",
  { timeout: 5000 },
  async () => {
    const users = new AccessEntries(
      store(),
      "t:user",
      z.object({ email: z.string() }),
      60,
    );
    for (const id of ["u1", "u2"])
      await users.get(id, async () => ({ email: `${id}@example.test` }));
    await users.clear("u1");
    assert.equal(await users.get("u1", async () => null), null);
    assert.ok(await users.get("u2", async () => assert.fail()));
  },
);

test(
  "every endpoint that changes access reads it from the database",
  { timeout: 5000 },
  () => {
    for (const [id, definition] of Object.entries(endpointRegistry))
      if (
        ["user", "roles", "permissions"].includes(definition.module) &&
        definition.method !== "GET"
      )
        assert.equal(definition.access.live, true, id);
  },
);
// @feature:redis && auth:end
