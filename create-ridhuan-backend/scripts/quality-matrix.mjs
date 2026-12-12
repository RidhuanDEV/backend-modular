import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { frameworkList } from "../src/frameworks.mjs";
import { FEATURE_PRESETS, parseFeaturesFlag, resolveFeatures } from "../dist/features.js";

export const digest = bytes => "sha512-" + createHash("sha512").update(bytes).digest("base64");

export function qualityPlan(catalog) {
  const plan = [];
  assert.deepEqual(catalog.frameworks.map(item => item.id).sort(), frameworkList.map(item => item.id).sort());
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
