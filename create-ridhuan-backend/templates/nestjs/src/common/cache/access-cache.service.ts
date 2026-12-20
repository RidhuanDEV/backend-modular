// @feature:auth:start
import { randomInt, randomUUID } from "node:crypto";
import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type Redis from "ioredis";
import type { AppConfig } from "../../config/env.validation";
import { RedisService } from "../../platform/redis/redis.service";
import { isRecord } from "./cache.service";

export type AccessRedis = Pick<Redis, "mget" | "set">;

const READ_TIMEOUT_MS = 200;
const CLEAR_TIMEOUT_MS = 1000;
const CLEAR_ATTEMPTS = 3;
const PAUSE_MS = 1000;
// Markers outlive every entry written under an older marker.
const MARKER_GRACE_SECONDS = 300;

async function within<T>(work: Promise<T>, milliseconds: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new Error("Redis timed out")),
      milliseconds,
    );
  });
  try {
    return await Promise.race([work, limit]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Caches access facts until they change. Every entry stores the marker that was
 * current before its database read, and clear() replaces the marker. A slow
 * request therefore cannot write old access back after an administrator's change.
 * The lifetime only matters when clear() cannot reach Redis.
 */
export class AccessEntries<T> {
  private readonly logger = new Logger(AccessEntries.name);
  private readonly loading = new Map<string, Promise<T | null>>();
  private pausedUntil = 0;

  constructor(
    private readonly client: () => AccessRedis | undefined,
    private readonly prefix: string,
    private readonly guard: (value: unknown) => value is T,
    private readonly lifetimeSeconds: number,
    /** One marker for all entries, for changes that can affect any of them. */
    private readonly sharedMarker = false,
  ) {}

  async get(id: string, load: () => Promise<T | null>): Promise<T | null> {
    const client = this.client();
    if (!client || Date.now() < this.pausedUntil) return load();
    let marker: string;
    let raw: string | null;
    try {
      const [current, stored] = await within(
        client.mget(this.markerKey(id), this.valueKey(id)),
        READ_TIMEOUT_MS,
      );
      marker = current ?? "";
      raw = stored ?? null;
    } catch {
      // Never grant access from a failed read. Skip Redis briefly so an outage adds no delay.
      this.pausedUntil = Date.now() + PAUSE_MS;
      this.logger.warn("Access cache unavailable; using database");
      return load();
    }
    const cached = this.parse(raw, marker);
    if (cached !== null) return cached;

    // The marker is part of the key, so nobody joins a read that began before a change.
    const key = `${id}:${marker}`;
    const running = this.loading.get(key);
    if (running) return running;
    const work = this.fill(client, id, marker, load).finally(() =>
      this.loading.delete(key),
    );
    this.loading.set(key, work);
    return work;
  }

  /** Call after the transaction commits. The change is already saved, so this never throws. */
  async clear(id = ""): Promise<void> {
    const client = this.client();
    if (!client) return;
    const lifetime = this.lifetimeSeconds + MARKER_GRACE_SECONDS;
    for (let attempt = 1; attempt <= CLEAR_ATTEMPTS; attempt++) {
      try {
        await within(
          client.set(this.markerKey(id), randomUUID(), "EX", lifetime),
          CLEAR_TIMEOUT_MS,
        );
        return;
      } catch {
        this.logger.error(
          `Access cache could not be cleared (attempt ${attempt}); stale for at most ${this.lifetimeSeconds}s`,
        );
      }
    }
  }

  private async fill(
    client: AccessRedis,
    id: string,
    marker: string,
    load: () => Promise<T | null>,
  ): Promise<T | null> {
    const value = await load();
    // Missing users are not cached: only a positive answer is worth repeating.
    if (value === null) return null;
    const spread = Math.floor(this.lifetimeSeconds / 10);
    try {
      await within(
        client.set(
          this.valueKey(id),
          JSON.stringify({ marker, value }),
          "EX",
          this.lifetimeSeconds - randomInt(spread + 1),
        ),
        READ_TIMEOUT_MS,
      );
    } catch {
      this.logger.warn("Access cache write failed");
    }
    return value;
  }

  private parse(raw: string | null, marker: string): T | null {
    if (raw === null) return null;
    try {
      const entry: unknown = JSON.parse(raw);
      return isRecord(entry) &&
        entry.marker === marker &&
        this.guard(entry.value)
        ? entry.value
        : null;
    } catch {
      return null;
    }
  }

  private markerKey(id: string): string {
    return `${this.prefix}:marker:${this.sharedMarker ? "all" : id}`;
  }

  private valueKey(id: string): string {
    return `${this.prefix}:value:${id}`;
  }
}

export interface CachedUser {
  email: string;
  // @feature:rbac:start
  roleId: string;
  // @feature:rbac:end
}
function isCachedUser(value: unknown): value is CachedUser {
  return (
    isRecord(value) &&
    // @feature:rbac:start
    typeof value.roleId === "string" &&
    // @feature:rbac:end
    typeof value.email === "string"
  );
}
// @feature:rbac:start
function isNameList(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((item) => typeof item === "string")
  );
}
// @feature:rbac:end

@Injectable()
export class AccessCacheService {
  readonly users: AccessEntries<CachedUser>;
  // @feature:rbac:start
  /** Renaming or deleting one permission can affect any role, so all roles share a marker. */
  readonly roles: AccessEntries<string[]>;
  // @feature:rbac:end

  constructor(config: ConfigService<AppConfig, true>, redis: RedisService) {
    const enabled = config.get("CACHE_ENABLED", { infer: true });
    const client = () => (enabled ? redis.getClient() : undefined);
    const prefix = `${config.get("REDIS_NAMESPACE", { infer: true })}:access:v1`;
    const lifetime = config.get("ACCESS_CACHE_TTL_SECONDS", { infer: true });
    this.users = new AccessEntries(
      client,
      `${prefix}:user`,
      isCachedUser,
      lifetime,
    );
    // @feature:rbac:start
    this.roles = new AccessEntries(
      client,
      `${prefix}:role`,
      isNameList,
      lifetime,
      true,
    );
    // @feature:rbac:end
  }
}
// @feature:auth:end
