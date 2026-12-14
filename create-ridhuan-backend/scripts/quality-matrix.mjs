import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { frameworkList, stableIds } from "../src/frameworks.mjs";
import { FEATURE_PRESETS, parseFeaturesFlag, resolveFeatures } from "../dist/features.js";

export const digest = bytes => "sha512-" + createHash("sha512").update(bytes).digest("base64");

export function qualityPlan(catalog) {
  const plan = [];
  assert.deepEqual(catalog.frameworks.map(item => item.id).sort(), [...stableIds].sort());
  for (const { id, providers, guideCase } of frameworkList) {
    const item = catalog.frameworks.find(entry => entry.id === id);
    assert.deepEqual(item.providers, providers);
    assert.deepEqual(item.presets, Object.keys(FEATURE_PRESETS));
    const selection = guideCase.selection;
    const alias = selection[0] === "--preset" ? selection[1] : undefined;
    if (alias) assert(item.presets.includes(alias));
    else assert.equal(selection[0], "--features");
    for (const database of providers) {
      for (const preset of item.presets) {
        plan.push({ backend: id, database, profile: preset === alias ? "limited" : preset,
          flags: ["--preset", preset], features: FEATURE_PRESETS[preset] });
      }
      if (!alias) plan.push({ backend: id, database, profile: "limited", flags: selection,
        features: resolveFeatures(parseFeaturesFlag(selection[1])).features });
    }
  }
  return plan;
}

const guideChecks = ["agentsCreated", "claudeCreated", "agentsCodeMap", "claudeLinksToMap",
  "claudeLinksToContract", "noFeatureMarkersInMap"];
const required = ["install", "metadata and generated guides", "active provider and feature guidance",
  "build", "migrate", "/health:200", "/live:200", "/ready:200", "application port closed after teardown"];

export function verifyRuntime(report, expected) {
  assert.equal(report.integrity, expected.integrity);
  assert.equal(report.version, expected.version);
  assert.equal(report.source, "tarball");
  assert.equal(report.fixtureServicesStopped, true);
  assert.equal(report.failureCount, 0);
  assert.equal(report.caseCount, expected.cases.length);
  assert.equal(report.cases.length, expected.cases.length);
  assert.match(report.runId, /^\d{14}-[a-f0-9]{6}$/);
  for (const { backend, database, profile, features } of expected.cases) {
    const label = [backend, database, profile].join("/");
    const matches = report.cases.filter(row =>
      row.backend === backend && row.database === database && row.profile === profile);
    assert.equal(matches.length, 1, label);
    const [row] = matches;
    assert.equal(row.status, "PASS", label);
    assert.deepEqual(row.features, features, label);
    assert.equal(row.guidebook, true, label);
    assert(guideChecks.every(key => row.guides[key] === true), label);
    assert(Number.isSafeInteger(row.codeMapPathCount) && row.codeMapPathCount > 0, label);
    assert.deepEqual(row.missingCodeMapPaths, [], label);
    assert(Array.isArray(row.checks) && required.every(check => row.checks.includes(check)), label);
    if (profile === "full") assert.match(row.example, /^PASS /, label);
    if (features.includes("email-worker")) {
      assert(row.checks.includes("live notification observed and replay deduplicated"), label);
      assert(row.checks.includes(backend === "fastapi" ? "emailStatus:SENT" :
        "native worker independent start and stop"), label);
    }
  }
}


export function rustScaffolds() {
  return ["postgresql", "mysql"].flatMap(database =>
    Object.entries({
      minimal: FEATURE_PRESETS.minimal,
      "auth-rbac": FEATURE_PRESETS["auth-rbac"],
      limited: ["auth", "notifications"],
      s3: ["auth", "uploads"],
      full: FEATURE_PRESETS.full,
    }).map(([profile, features]) => ({
      backend: "rust", database, profile, features, scaffold: "PASS", runtime: "NOT_RUN",
    })));
}

export function verifyRustRuntime(report, expected) {
  const plan = rustScaffolds();
  assert.deepEqual(expected.rustCases ?? expected.experimentalCases, plan, "Rust scaffold coverage differs from expected profiles");
  assert.equal(report.integrity, expected.integrity);
  assert.match(report.run, /^\d{14}-[a-f0-9]{6}$/);
  assert.equal(report.servicesStopped, true);
  assert.equal(report.storage, 2, "Expected one S3 write per provider");
  assert.equal(report.smtp, 2, "Expected one email per provider");
  assert(Number.isSafeInteger(report.otlp) && report.otlp >= 2, "Missing telemetry");
  assert.equal(report.cases.length, plan.length);
  for (const { database, profile } of plan) {
    const matches = report.cases.filter(row => row.provider === database && row.profile === profile);
    assert.equal(matches.length, 1, "Rust " + database + "/" + profile);
    assert.equal(matches[0].status, "PASS");
  }
}
