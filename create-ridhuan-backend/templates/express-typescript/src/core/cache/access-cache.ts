// @feature:auth:start
import { randomInt, randomUUID } from "node:crypto";
import type { Redis } from "ioredis";
import { z, type ZodType } from "zod";
import { env } from "../../config/env.js";
import { redis } from "../../config/redis.js";
import { logger } from "../logger/logger.js";
import { currentEndpoint } from "../http/endpoint-context.js";
import { endpointPolicy } from "../http/endpoint-registry.js";

type Client = Pick<Redis, "mget" | "set">;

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
  private readonly loading = new Map<string, Promise<T | null>>();
  private readonly envelope: ZodType<{ marker: string; value: T }>;
  private pausedUntil = 0;

  constructor(
    private readonly client: Client | null,
    private readonly prefix: string,
    schema: ZodType<T>,
    private readonly lifetimeSeconds: number,
    /** One marker for all entries, for changes that can affect any of them. */
    private readonly sharedMarker = false,
  ) {
    this.envelope = z.object({ marker: z.string(), value: schema });
  }

  async get(id: string, load: () => Promise<T | null>): Promise<T | null> {
    const client = this.client;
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
      logger.warn("Access cache unavailable; using database");
      return load();
    }
    const cached = this.parse(raw);
    if (cached && cached.marker === marker) return cached.value;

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
    if (!this.client) return;
    const lifetime = this.lifetimeSeconds + MARKER_GRACE_SECONDS;
    for (let attempt = 1; attempt <= CLEAR_ATTEMPTS; attempt++) {
      try {
        await within(
          this.client.set(this.markerKey(id), randomUUID(), "EX", lifetime),
          CLEAR_TIMEOUT_MS,
        );
        return;
      } catch {
        logger.error(
          { attempt, staleForAtMostSeconds: this.lifetimeSeconds },
          "Access cache could not be cleared",
        );
      }
    }
  }

  private async fill(
    client: Client,
    id: string,
    marker: string,
    load: () => Promise<T | null>,
  ): Promise<T | null> {
    const value = await load();
    // Missing users are not cached: only a positive answer is worth repeating.
    if (value === null) return null;
    const spread = Math.floor(this.lifetimeSeconds / 10);
    const seconds = this.lifetimeSeconds - randomInt(spread + 1);
    try {
      await within(
        client.set(
          this.valueKey(id),
          JSON.stringify({ marker, value }),
          "EX",
          seconds,
        ),
        READ_TIMEOUT_MS,
      );
    } catch {
      logger.warn("Access cache write failed");
    }
    return value;
  }

  private parse(raw: string | null): { marker: string; value: T } | null {
    if (raw === null) return null;
    try {
      const value: unknown = JSON.parse(raw);
      return this.envelope.safeParse(value).data ?? null;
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

const client = env.CACHE_ENABLED ? redis : null;
const prefix = `${env.REDIS_NAMESPACE}:access:v1`;

const cachedUser = z.object({
  email: z.string(),
  // @feature:rbac:start
  roleId: z.string(),
  // @feature:rbac:end
});
export type CachedUser = z.infer<typeof cachedUser>;

export const userAccess = new AccessEntries<CachedUser>(
  client,
  `${prefix}:user`,
  cachedUser,
  env.ACCESS_CACHE_TTL_SECONDS,
);
// @feature:rbac:start
/** Renaming or deleting one permission can affect any role, so all roles share a marker. */
export const roleAccess = new AccessEntries<string[]>(
  client,
  `${prefix}:role`,
  z.array(z.string()),
  env.ACCESS_CACHE_TTL_SECONDS,
  true,
);
// @feature:rbac:end

/** Endpoints marked `live` always read access from the database. */
export function requiresLiveAccess(): boolean {
  const context = currentEndpoint();
  if (!context) return true;
  const { access } = endpointPolicy(context.endpointId);
  return access.kind === "internal" && access.live === true;
}
// @feature:auth:end
