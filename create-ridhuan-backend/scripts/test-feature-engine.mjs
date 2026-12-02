import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { parseCliArgs } from "../dist/arguments.js";
import {
  ALL_FEATURES,
  FEATURE_PRESETS,
  parseFeaturesFlag,
  resolveFeatures,
} from "../dist/features.js";
import {
  applyFeaturePruning,
  evaluateFeatureExpression,
  pruneComposeYaml,
  stripFeatureMarkers,
} from "../dist/scaffold/prune.js";

test("resolveFeatures auto-resolves transitive DAG dependencies in canonical order", () => {
  const emailOnly = resolveFeatures(["email-worker"]);
  assert.deepEqual(emailOnly.features, ["auth", "notifications", "email-worker"]);
  assert.deepEqual(emailOnly.autoAdded, ["auth", "notifications"]);

  const uploadsOnly = resolveFeatures(["uploads"]);
  assert.deepEqual(uploadsOnly.features, ["auth", "uploads"]);
  assert.deepEqual(uploadsOnly.autoAdded, ["auth"]);

  const redisOnly = resolveFeatures(["redis"]);
  assert.deepEqual(redisOnly.features, ["redis"]);
  assert.deepEqual(redisOnly.autoAdded, []);

  const authAudit = resolveFeatures(["audit", "auth"]);
  assert.deepEqual(authAudit.features, ["auth", "audit"]);
  assert.deepEqual(authAudit.autoAdded, []);

  const minimal = resolveFeatures([]);
  assert.deepEqual(minimal.features, []);
  assert.deepEqual(minimal.autoAdded, []);
});

test("parseFeaturesFlag and parseCliArgs validate presets, features, and conflicts", () => {
  assert.deepEqual(parseFeaturesFlag("core"), []);
  assert.deepEqual(parseFeaturesFlag("none"), []);
  assert.deepEqual(parseFeaturesFlag("auth, redis , uploads,auth"), [
    "auth",
    "redis",
    "uploads",
  ]);
  assert.throws(() => parseFeaturesFlag("auth,unknown_mod"), /Unknown feature/);

  const parsedPreset = parseCliArgs(["my-api", "--preset", "auth-rbac", "--yes"]);
  assert.equal(parsedPreset.preset, "auth-rbac");
  assert.deepEqual(FEATURE_PRESETS["auth-rbac"], ["auth", "rbac"]);

  const parsedCustom = parseCliArgs(["my-api", "--features", "auth,redis"]);
  assert.deepEqual(parsedCustom.features, ["auth", "redis"]);

  assert.throws(
    () => parseCliArgs(["my-api", "--preset", "minimal", "--features", "auth"]),
    /not both/,
  );
  assert.throws(
    () => parseCliArgs(["my-api", "--preset", "enterprise"]),
    /Preset must be/,
  );
});

test("evaluateFeatureExpression and stripFeatureMarkers support negation, boolean logic, else, and nesting", () => {
  const enabled = new Set(["auth", "uploads"]);
  assert.equal(evaluateFeatureExpression("auth", enabled), true);
  assert.equal(evaluateFeatureExpression("!rbac", enabled), true);
  assert.equal(evaluateFeatureExpression("auth && !rbac", enabled), true);
  assert.equal(evaluateFeatureExpression("auth && rbac", enabled), false);
  assert.equal(evaluateFeatureExpression("rbac || uploads", enabled), true);
  assert.throws(() => evaluateFeatureExpression("nope", enabled), /Unknown feature/);

  const sample = [
    "const base = true;",
    "// @feature:auth:start",
    "const authOn = true;",
    "// @feature:rbac:start",
    "const rbacOn = true;",
    "// @feature:rbac:else",
    "const ownerOnly = true;",
    "// @feature:rbac:end",
    "// @feature:auth:end",
    "# @feature:notifications:start",
    "NOTIF_LINE=1",
    "# @feature:notifications:end",
  ].join("\n");

  const stripped = stripFeatureMarkers(sample, enabled, "sample.ts");
  assert.equal(stripped.changed, true);
  assert.equal(
    stripped.content,
    ["const base = true;", "const authOn = true;", "const ownerOnly = true;"].join("\n"),
  );

  assert.throws(
    () =>
      stripFeatureMarkers(
        "// @feature:auth:start\nconst x = 1;\n",
        enabled,
        "broken.ts",
      ),
    /Unclosed @feature:auth:start/,
  );
  assert.throws(
    () =>
      stripFeatureMarkers(
        "// @feature:auth:start\n// @feature:rbac:end\n",
        enabled,
        "mismatch.ts",
      ),
    /Mismatched @feature:rbac:end/,
  );
});

test("pruneComposeYaml strips disabled services and depends_on references cleanly", () => {
  const compose = [
    "services:",
    "  postgres:",
    "    image: postgres:17-alpine",
    "  redis:",
    "    image: redis:7-alpine",
    "  app:",
    "    depends_on:",
    "      postgres:",
    "        condition: service_healthy",
    "      redis:",
    "        condition: service_healthy",
    "  worker:",
    "    command: npm run worker",
    "volumes:",
    "  pgdata:",
  ].join("\n");

  const pruned = pruneComposeYaml(compose, new Set(["redis", "worker"]));
  assert.ok(pruned.includes("postgres:"));
  assert.ok(pruned.includes("app:"));
  assert.ok(pruned.includes("volumes:"));
  assert.equal(pruned.includes("redis:"), false);
  assert.equal(pruned.includes("worker:"), false);
});

test("applyFeaturePruning deletes excluded files, deps, scripts, env vars, and lockfile", async () => {
  const dir = await mkdtemp(join(tmpdir(), "feature-prune-test-"));
  try {
    await mkdir(join(dir, "src", "modules", "upload"), { recursive: true });
    await writeFile(
      join(dir, "src", "modules", "upload", "upload.service.ts"),
      "export const upload = 1;\n",
    );
    await writeFile(
      join(dir, "src", "app.ts"),
      [
        "export const routes = [",
        "  // @feature:auth:start",
        '  "/api/auth",',
        "  // @feature:auth:end",
        "  // @feature:uploads:start",
        '  "/api/upload",',
        "  // @feature:uploads:end",
        "];",
      ].join("\n"),
    );
    await writeFile(
      join(dir, "package.json"),
      JSON.stringify(
        {
          name: "demo",
          scripts: { build: "tsc", "uploads:cleanup": "node cleanup.js" },
          dependencies: { express: "^5.0.0", multer: "^2.5.0" },
          devDependencies: { "@types/multer": "^2.0.0", typescript: "^5.7.0" },
        },
        null,
        2,
      ),
    );
    await writeFile(join(dir, "package-lock.json"), "{}\n");
    await writeFile(
      join(dir, "Dockerfile"),
      "COPY package.json package-lock.json ./\nRUN npm ci\nRUN npm ci --omit=dev\n",
    );
    await writeFile(
      join(dir, ".env"),
      "PORT=3000\nUPLOAD_STORAGE=local\nS3_BUCKET=uploads\nJWT_SECRET=abc\n",
    );
    await writeFile(join(dir, "template-features.json"), "{}\n");

    const manifest = {
      schemaVersion: 1,
      features: {
        auth: {
          requires: [],
          files: [],
          migrations: {},
          dependencies: [],
          devDependencies: [],
          scripts: [],
          envKeys: ["JWT_SECRET"],
          composeServices: [],
        },
        uploads: {
          requires: ["auth"],
          files: ["src/modules/upload/**"],
          migrations: {},
          dependencies: ["multer"],
          devDependencies: ["@types/multer"],
          scripts: ["uploads:cleanup"],
          envKeys: ["UPLOAD_*", "S3_*"],
          composeServices: ["minio"],
        },
      },
    };

    const result = await applyFeaturePruning(dir, manifest, ["auth"], "postgresql");
    assert.equal(result.lockfilePruned, true);
    assert.equal(existsSync(join(dir, "src", "modules", "upload")), false);
    assert.equal(existsSync(join(dir, "package-lock.json")), false);
    assert.equal(existsSync(join(dir, "template-features.json")), false);

    const appTs = await readFile(join(dir, "src", "app.ts"), "utf8");
    assert.ok(appTs.includes('"/api/auth"'));
    assert.equal(appTs.includes('"/api/upload"'), false);
    assert.equal(appTs.includes("@feature:"), false);

    const pkg = JSON.parse(await readFile(join(dir, "package.json"), "utf8"));
    assert.equal("multer" in pkg.dependencies, false);
    assert.equal("@types/multer" in pkg.devDependencies, false);
    assert.equal("uploads:cleanup" in pkg.scripts, false);
    assert.equal("express" in pkg.dependencies, true);

    const df = await readFile(join(dir, "Dockerfile"), "utf8");
    assert.ok(df.includes("COPY package.json ./"));
    assert.ok(df.includes("RUN npm install --omit=dev"));

    const envText = await readFile(join(dir, ".env"), "utf8");
    assert.ok(envText.includes("JWT_SECRET=abc"));
    assert.equal(envText.includes("UPLOAD_STORAGE"), false);
    assert.equal(envText.includes("S3_BUCKET"), false);

    // Ensure ALL_FEATURES list remains complete (8 optional features).
    assert.equal(ALL_FEATURES.length, 8);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
