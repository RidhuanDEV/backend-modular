import rateLimit, {
  ipKeyGenerator,
  type RateLimitRequestHandler,
} from "express-rate-limit";
// @feature:redis:start
import RedisStore from "rate-limit-redis";
import type { RedisReply } from "rate-limit-redis";
import { redis } from "../../config/redis.js";
// @feature:redis:end
import { env } from "../../config/env.js";
// @feature:redis && otel:start
import { observed } from "../observability/telemetry.js";
// @feature:redis && otel:end
// @feature:auth:start
import type { Request } from "express";
// @feature:auth:end

// @feature:redis:start
function isRedisData(value: unknown): value is string | number | boolean {
  return (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  );
}
// @feature:redis:end

const policies = {
  // @feature:auth:start
  auth: {
    windowMs: env.RATE_LIMIT_AUTH_WINDOW_MS,
    limit: env.RATE_LIMIT_AUTH_MAX,
  },
  // @feature:auth:end
  public: {
    windowMs: env.RATE_LIMIT_PUBLIC_WINDOW_MS,
    limit: env.RATE_LIMIT_PUBLIC_MAX,
  },
  internal: {
    windowMs: env.RATE_LIMIT_INTERNAL_WINDOW_MS,
    limit: env.RATE_LIMIT_INTERNAL_MAX,
  },
};

export type RateLimitGroup = keyof typeof policies;

function createLimiter(
  group: RateLimitGroup,
  // @feature:redis:start
  bucket: string = group,
  // @feature:redis:end
  // @feature:auth:start
  accountKey?: (req: Request) => string | undefined,
  // @feature:auth:end
): RateLimitRequestHandler {
  const config = policies[group];
  // @feature:redis:start
  const store =
    env.RATE_LIMIT_STORE === "redis" && redis
      ? new RedisStore({
          prefix: `${env.REDIS_NAMESPACE}:rate:${bucket}:`,
          sendCommand: async (...args: string[]): Promise<RedisReply> => {
            if (!redis)
              throw new Error("Redis rate limit store is unavailable");
            const command = args[0];
            if (!command) throw new Error("Missing Redis command");
            const connection = redis;
            const call = () => connection.call(command, ...args.slice(1));
            const runner = { exec: call };
            // @feature:otel:start
            runner.exec = () => observed("redis", call);
            // @feature:otel:end
            const reply = await runner.exec();
            if (isRedisData(reply)) return reply;
            if (Array.isArray(reply) && reply.every(isRedisData)) return reply;
            throw new Error("Unsupported Redis rate limit reply");
          },
        })
      : undefined;
  // @feature:redis:end
  const failOpen = { value: true };
  // @feature:auth:start
  failOpen.value = group !== "auth";
  // @feature:auth:end
  return rateLimit({
    // @feature:redis:start
    ...(store ? { store } : {}),
    // @feature:redis:end
    windowMs: config.windowMs,
    limit: config.limit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    skip: (req) =>
      group === "public" && ["/health", "/live", "/ready"].includes(req.path),
    passOnStoreError: failOpen.value,
    keyGenerator: (req) => {
      // @feature:auth:start
      const account = accountKey?.(req);
      if (account !== undefined) return `account:${account}`;
      if (group === "internal" && req.user) return `user:${req.user.id}`;
      // @feature:auth:end
      return ipKeyGenerator(req.ip ?? "127.0.0.1");
    },
    message: { success: false, message: "Too many requests", errors: [] },
  });
}

const limiters: Record<RateLimitGroup, RateLimitRequestHandler> = {
  // @feature:auth:start
  auth: createLimiter("auth"),
  // @feature:auth:end
  public: createLimiter("public"),
  internal: createLimiter("internal"),
};

export function rateLimiter(group: RateLimitGroup): RateLimitRequestHandler {
  return limiters[group];
}

// @feature:auth:start
export function extractNormalizedAccountEmail(
  body: unknown,
): string | undefined {
  if (typeof body !== "object" || body === null || !("email" in body)) {
    return undefined;
  }
  const email: unknown = body.email;
  if (typeof email !== "string") return undefined;
  const normalized = email.trim().toLowerCase();
  return normalized.length > 0 ? normalized : undefined;
}

/**
 * Login attempts per target account, on top of the per-IP auth limit, so
 * credential stuffing spread across many IPs still hits a ceiling.
 */
export const loginAccountLimiter = createLimiter(
  "auth",
  // @feature:redis:start
  "auth-account",
  // @feature:redis:end
  (req) => extractNormalizedAccountEmail(req.body),
);
// @feature:auth:end
