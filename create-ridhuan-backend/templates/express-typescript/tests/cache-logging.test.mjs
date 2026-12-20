// @feature:redis:start
import "dotenv/config";
import assert from "node:assert/strict";
import test from "node:test";
import { Redis } from "ioredis";
import { z } from "zod";

test("cache failures omit Redis arguments and error details from warnings", async (t) => {
  process.env.DATABASE_URL =
    process.env.DB_PROVIDER === "mysql"
      ? "mysql://test:test@127.0.0.1:3306/test"
      : "postgresql://test:test@127.0.0.1:5432/test";
  process.env.JWT_SECRET = "test_secret_at_least_32_characters_long";
  process.env.CACHE_ENABLED = "true";
  process.env.RATE_LIMIT_STORE = "memory";
  process.env.REDIS_URL = "redis://127.0.0.1:6379";
  process.env.IS_DOCKER = "true";

  t.mock.method(Redis.prototype, "connect", async () => {});
  const { redis } = await import("../dist/config/redis.js");
  assert.ok(redis);
  // The connection is mocked, so mark it as open. Reads skip Redis otherwise.
  redis.status = "ready";
  t.after(() => redis.disconnect());

  const { cacheService } = await import("../dist/core/cache/cache.service.js");
  const { logger } = await import("../dist/core/logger/logger.js");
  const warnings = t.mock.method(logger, "warn", () => {});
  const privateValue = "private-search@example.invalid";
  const key = `user:list:${privateValue}`;
  const pattern = `${key}*`;
  const reject = async () => {
    throw new Error(`Redis reported a failing command for ${privateValue}`);
  };
  const get = t.mock.method(redis, "get", reject);
  const set = t.mock.method(redis, "set", reject);
  const del = t.mock.method(redis, "del", reject);
  const scan = t.mock.method(redis, "scan", reject);

  assert.equal(await cacheService.get(key, z.string()), null);
  await cacheService.set(key, "cached");
  await cacheService.del(key);
  await cacheService.invalidatePattern(pattern);

  for (const method of [get, set, del, scan]) {
    assert.equal(method.mock.callCount(), 1);
    assert.ok(
      method.mock.calls[0].arguments.some(
        (argument) =>
          typeof argument === "string" && argument.includes(privateValue),
      ),
    );
  }
  assert.deepEqual(
    warnings.mock.calls.map(({ arguments: args }) => args),
    [
      ["Cache read failed; using database"],
      ["Cache write failed"],
      ["Cache delete failed"],
      ["Cache invalidation failed"],
    ],
  );
});
// @feature:redis:end
