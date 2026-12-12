import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { objectRecord } from "./templates.js";
import type {
  DatabaseProvider,
  FeatureId,
  FeaturePreset,
  FeatureSpec,
  TemplateFeatureManifest,
} from "./types.js";

export const ALL_FEATURES: readonly FeatureId[] = [
  "auth",
  "rbac",
  "audit",
  "redis",
  "uploads",
  "notifications",
  "email-worker",
  "otel",
] as const;

export interface FeatureMeta {
  readonly id: FeatureId;
  readonly label: string;
  readonly hint: string;
  readonly requires: readonly FeatureId[];
}

export const FEATURE_CATALOG: readonly FeatureMeta[] = [
  {
    id: "auth",
    label: "Authentication & Users",
    hint: "JWT, refresh sessions/cookies, register/login/me",
    requires: [],
  },
  {
    id: "rbac",
    label: "RBAC Roles & Permissions",
    hint: "Live-DB roles, permissions, anti-escalation (requires auth)",
    requires: ["auth"],
  },
  {
    id: "audit",
    label: "Activity Audit Logs",
    hint: "Transactional activity_logs for mutations",
    requires: [],
  },
  {
    id: "redis",
    label: "Redis Cache & Rate Limit",
    hint: "Shared Redis rate limiting and response caching",
    requires: [],
  },
  {
    id: "uploads",
    label: "File Uploads (Local / S3)",
    hint: "Magic-byte validation, local/S3 storage, cleanup (requires auth)",
    requires: ["auth"],
  },
  {
    id: "notifications",
    label: "Notifications & SSE Stream",
    hint: "In-app notifications and bounded SSE stream (requires auth)",
    requires: ["auth"],
  },
  {
    id: "email-worker",
    label: "Email Outbox Worker (SMTP)",
    hint: "Transactional email_jobs outbox and SMTP worker (requires notifications)",
    requires: ["notifications"],
  },
  {
    id: "otel",
    label: "OpenTelemetry Collector",
    hint: "OTel collector config and telemetry pipeline",
    requires: [],
  },
] as const;

export const FEATURE_PRESETS: Readonly<Record<FeaturePreset, readonly FeatureId[]>> = {
  minimal: [],
  "auth-rbac": ["auth", "rbac"],
  full: ALL_FEATURES,
} as const;

const FEATURE_SET: ReadonlySet<string> = new Set(ALL_FEATURES);
const REQUIRES_MAP: ReadonlyMap<FeatureId, readonly FeatureId[]> = new Map(
  FEATURE_CATALOG.map((item) => [item.id, item.requires]),
);

export function isFeatureId(value: string): value is FeatureId {
  return FEATURE_SET.has(value);
}

export function isFeaturePreset(value: string): value is FeaturePreset {
  return value === "minimal" || value === "auth-rbac" || value === "full";
}

export function featureCapabilities(manifest: TemplateFeatureManifest) {
  const features = ALL_FEATURES.filter(id => manifest.features[id] !== undefined);
  const presets = Object.keys(FEATURE_PRESETS).filter(isFeaturePreset)
    .filter(name => FEATURE_PRESETS[name].every(id => features.includes(id)));
  return { features, presets };
}

export function parseFeaturesFlag(raw: string): FeatureId[] {
  const trimmed = raw.trim();
  if (trimmed === "" || trimmed === "none" || trimmed === "core") return [];
  const parsed: FeatureId[] = [];
  for (const token of trimmed.split(",")) {
    const id = token.trim().toLowerCase();
    if (!id || id === "core") continue;
    if (!isFeatureId(id)) {
      throw new Error(
        `Unknown feature "${id}". Valid features: ${ALL_FEATURES.join(", ")}`,
      );
    }
    if (!parsed.includes(id)) parsed.push(id);
  }
  return parsed;
}

export interface ResolvedFeatures {
  readonly features: readonly FeatureId[];
  readonly autoAdded: readonly FeatureId[];
}

export function resolveFeatures(
  requested: readonly FeatureId[],
  manifest?: TemplateFeatureManifest,
): ResolvedFeatures {
  const requestedSet = new Set<FeatureId>(requested);
  const resolved = new Set<FeatureId>();
  const visiting = new Set<FeatureId>();

  const visit = (id: FeatureId): void => {
    if (manifest && !manifest.features[id])
      throw new Error("Unsupported feature in selected template: " + id);
    if (resolved.has(id)) return;
    if (visiting.has(id)) {
      throw new Error(`Circular feature dependency detected involving "${id}"`);
    }
    visiting.add(id);
    const deps = manifest?.features[id]?.requires ?? REQUIRES_MAP.get(id) ?? [];
    for (const dep of deps) {
      visit(dep);
    }
    visiting.delete(id);
    resolved.add(id);
  };

  for (const id of requested) {
    visit(id);
  }

  const ordered = ALL_FEATURES.filter((id) => resolved.has(id));
  const autoAdded = ordered.filter((id) => !requestedSet.has(id));
  return { features: ordered, autoAdded };
}

function readStringArray(
  record: Record<string, unknown>,
  key: string,
  label: string,
): readonly string[] {
  const value = record[key];
  if (value === undefined) return [];
  if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) {
    throw new Error(`Invalid string array "${key}" in ${label}`);
  }
  return value;
}

function readFeatureArray(
  record: Record<string, unknown>,
  key: string,
  label: string,
): readonly FeatureId[] {
  const raw = readStringArray(record, key, label);
  const out: FeatureId[] = [];
  for (const item of raw) {
    if (!isFeatureId(item)) {
      throw new Error(`Unknown feature "${item}" in ${label}.${key}`);
    }
    out.push(item);
  }
  return out;
}

function readMigrationsMap(
  record: Record<string, unknown>,
  label: string,
): Partial<Record<DatabaseProvider, readonly string[]>> {
  const value = record.migrations;
  if (value === undefined) return {};
  const obj = objectRecord(value, `${label}.migrations`);
  const result: Partial<Record<DatabaseProvider, readonly string[]>> = {};
  if (obj.postgresql !== undefined) {
    result.postgresql = readStringArray(obj, "postgresql", `${label}.migrations`);
  }
  if (obj.mysql !== undefined) {
    result.mysql = readStringArray(obj, "mysql", `${label}.migrations`);
  }
  return result;
}

export async function readFeatureManifest(
  sourceDir: string,
): Promise<TemplateFeatureManifest | undefined> {
  const manifestPath = join(sourceDir, "template-features.json");
  if (!existsSync(manifestPath)) return undefined;
  const raw: unknown = JSON.parse(await readFile(manifestPath, "utf8"));
  const rootObj = objectRecord(raw, "template-features.json");
  if (rootObj.schemaVersion !== 1) {
    throw new Error("Unsupported template-features.json schemaVersion");
  }
  const featuresObj = objectRecord(rootObj.features, "template-features.json features");
  const parsedFeatures: Partial<Record<FeatureId, FeatureSpec>> = {};
  for (const [key, value] of Object.entries(featuresObj)) {
    if (!isFeatureId(key)) {
      throw new Error(`Unknown feature "${key}" in template-features.json`);
    }
    const specObj = objectRecord(value, `feature ${key}`);
    parsedFeatures[key] = {
      requires: readFeatureArray(specObj, "requires", `feature ${key}`),
      files: readStringArray(specObj, "files", `feature ${key}`),
      migrations: readMigrationsMap(specObj, `feature ${key}`),
      dependencies: readStringArray(specObj, "dependencies", `feature ${key}`),
      devDependencies: readStringArray(specObj, "devDependencies", `feature ${key}`),
      scripts: readStringArray(specObj, "scripts", `feature ${key}`),
      envKeys: readStringArray(specObj, "envKeys", `feature ${key}`),
      composeServices: readStringArray(specObj, "composeServices", `feature ${key}`),
    };
  }
  return {
    schemaVersion: 1,
    features: parsedFeatures,
  };
}
