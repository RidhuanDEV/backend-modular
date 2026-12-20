// @feature:otel:start
import { observed } from "../observability/telemetry.js";
// @feature:otel:end
import type { ZodType } from "zod";
import { redis } from "../../config/redis.js";
import { env } from "../../config/env.js";
import { logger } from "../logger/logger.js";
import { currentEndpoint } from "../http/endpoint-context.js";
import { endpointPolicy } from "../http/endpoint-registry.js";

function runObserved<T>(work: () => Promise<T>): Promise<T> {
  const runner = { exec: work };
  // @feature:otel:start
  runner.exec = () => observed("redis", work);
  // @feature:otel:end
  return runner.exec();
}

export class CacheService {
  constructor(
    private readonly prefix = "cache",
    private readonly respectEndpointPolicy = true,
  ) {}
  private key(key: string): string {
    return `${env.REDIS_NAMESPACE}:${this.prefix}:${key}`;
  }
  private allowed(): boolean {
    const context = currentEndpoint();
    return (
      !this.respectEndpointPolicy ||
      !context ||
      endpointPolicy(context.endpointId).cache === "read"
    );
  }

  async get<T>(key: string, schema: ZodType<T>): Promise<T | null> {
    return runObserved(async () => {
      if (!env.CACHE_ENABLED || !redis || !this.allowed()) return null;
      try {
        // While Redis reconnects, commands wait in a queue. Reads must not wait there.
        if (redis.status !== "ready") return null;
        const raw = await redis.get(this.key(key));
        if (raw === null) return null;
        const value: unknown = JSON.parse(raw);
        const parsed = schema.safeParse(value);
        return parsed.success ? parsed.data : null;
      } catch {
        logger.warn("Cache read failed; using database");
        return null;
      }
    });
  }

  async set(key: string, value: unknown, ttl = 300): Promise<void> {
    return runObserved(async () => {
      if (!env.CACHE_ENABLED || !redis || !this.allowed()) return;
      try {
        if (redis.status !== "ready") return;
        await redis.set(this.key(key), JSON.stringify(value), "EX", ttl);
      } catch {
        logger.warn("Cache write failed");
      }
    });
  }

  async del(key: string): Promise<void> {
    return runObserved(async () => {
      if (!env.CACHE_ENABLED || !redis) return;
      try {
        await redis.del(this.key(key));
      } catch {
        logger.warn("Cache delete failed");
      }
    });
  }

  async invalidatePattern(pattern: string): Promise<void> {
    return runObserved(async () => {
      if (!env.CACHE_ENABLED || !redis) return;
      try {
        let cursor = "0";
        do {
          const [next, keys] = await redis.scan(
            cursor,
            "MATCH",
            this.key(pattern),
            "COUNT",
            100,
          );
          if (keys.length > 0) await redis.del(...keys);
          cursor = next;
        } while (cursor !== "0");
      } catch {
        logger.warn("Cache invalidation failed");
      }
    });
  }
}

export const cacheService = new CacheService();
