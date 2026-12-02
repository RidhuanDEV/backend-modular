// @feature:otel:start
import { observed } from "../observability/telemetry";
// @feature:otel:end
import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { AppConfig } from "../../config/env.validation";
import type { PaginationMeta } from "../http/response";
import { RedisService } from "../../platform/redis/redis.service";

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isPaginationMeta(value: unknown): value is PaginationMeta {
  return (
    isRecord(value) &&
    typeof value.page === "number" &&
    typeof value.limit === "number" &&
    typeof value.totalItems === "number" &&
    typeof value.totalPages === "number" &&
    typeof value.hasNextPage === "boolean" &&
    typeof value.hasPrevPage === "boolean"
  );
}

@Injectable()
export class CacheService {
  private readonly logger = new Logger(CacheService.name);
  constructor(
    private readonly config: ConfigService<AppConfig, true>,
    private readonly redis: RedisService,
  ) {}

  private run<T>(work: () => Promise<T>): Promise<T> {
    // @feature:otel:start
    return observed("redis", work);
    // @feature:otel:else
    return work();
    // @feature:otel:end
  }

  private key(suffix: string): string {
    return `${this.config.get("REDIS_NAMESPACE", { infer: true })}:cache:v1:${suffix}`;
  }

  async get<T>(
    key: string,
    guard: (value: unknown) => value is T,
  ): Promise<T | undefined> {
    return this.run(async () => {
      if (!this.config.get("CACHE_ENABLED", { infer: true })) return undefined;
      try {
        const value = await this.redis.getClient()?.get(this.key(key));
        if (!value) return undefined;
        const parsed: unknown = JSON.parse(value);
        return guard(parsed) ? parsed : undefined;
      } catch (error) {
        this.logger.warn(
          `Cache read failed: ${error instanceof Error ? error.message : "unknown"}`,
        );
        return undefined;
      }
    });
  }

  async set<T>(key: string, value: T, seconds = 60): Promise<void> {
    return this.run(async () => {
      if (!this.config.get("CACHE_ENABLED", { infer: true })) return;
      try {
        await this.redis
          .getClient()
          ?.set(this.key(key), JSON.stringify(value), "EX", seconds);
      } catch (error) {
        this.logger.warn(
          `Cache write failed: ${error instanceof Error ? error.message : "unknown"}`,
        );
      }
    });
  }

  async version(namespace: string): Promise<string | undefined> {
    return this.run(async () => {
      if (!this.config.get("CACHE_ENABLED", { infer: true })) return undefined;
      try {
        const client = this.redis.getClient();
        if (!client) return undefined;
        return (await client.get(this.key(`version:${namespace}`))) ?? "0";
      } catch {
        return undefined;
      }
    });
  }

  async invalidate(namespace: string): Promise<void> {
    return this.run(async () => {
      if (!this.config.get("CACHE_ENABLED", { infer: true })) return;
      try {
        const client = this.redis.getClient();
        if (!client) return;
        await client.incr(this.key(`version:${namespace}`));
      } catch (error) {
        this.logger.warn(
          `Cache invalidation failed: ${error instanceof Error ? error.message : "unknown"}`,
        );
      }
    });
  }
}
