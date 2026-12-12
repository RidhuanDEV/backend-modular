import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { qualityPlan, verifyRuntime } from "./quality-matrix.mjs";

const catalog = JSON.parse(await readFile(new URL("../dist/framework-manifest.json", import.meta.url)));
const cases = qualityPlan(catalog);
const expected = { cases, version: "1.0.0", integrity: "fixture" };

test("all stable backend and provider combinations cover every distinct profile", () => {
  assert.equal(cases.length, 52);
  assert.equal(new Set(cases.map(row => [row.backend, row.database, row.features].join("/"))).size, 52);
  assert.equal(cases.filter(row => row.profile === "limited").length, 14);
  assert(!cases.some(row => row.backend === "rust"));
  assert.throws(() => qualityPlan({ frameworks: catalog.frameworks.slice(1) }));
});

function fixture() {
  return { ...expected, runId: "20261212000000-abcdef", source: "tarball", fixtureServicesStopped: true,
    caseCount: cases.length, failureCount: 0, cases: structuredClone(cases).map(row => ({
      ...row, status: "PASS", guidebook: true, codeMapPathCount: 2, missingCodeMapPaths: [],
      example: "PASS checked", guides: { agentsCreated: true, claudeCreated: true, agentsCodeMap: true,
        claudeLinksToMap: true, claudeLinksToContract: true, noFeatureMarkersInMap: true },
      checks: ["install", "metadata and generated guides", "active provider and feature guidance",
        "build", "migrate", "/health:200", "/live:200", "/ready:200", "application port closed after teardown",
        "live notification observed and replay deduplicated", "emailStatus:SENT", "native worker independent start and stop"],
    })) };
}

test("complete evidence passes", () => verifyRuntime(fixture(), expected));

for (const [name, mutate] of Object.entries({
  duplicate: m => { m.cases[0] = m.cases[1]; },
  missing: m => m.cases.pop(),
  skipped: m => { m.cases[0].status = "NOT_RUN"; },
  digest: m => { m.integrity = "other"; },
  run: m => { m.runId += "/"; },
  features: m => m.cases[0].features.push("extra"),
  guides: m => { m.cases[0].guides.claudeCreated = false; },
  example: m => { m.cases.find(row => row.profile === "full").example = "FAIL"; },
  teardown: m => { m.fixtureServicesStopped = false; },
  migration: m => { m.cases[0].checks = m.cases[0].checks.filter(check => check !== "migrate"); },
  replay: m => { m.cases.find(row => row.profile === "full").checks.splice(-3, 1); },
})) {
  test("reject " + name, () => {
    const report = fixture();
    mutate(report);
    assert.throws(() => verifyRuntime(report, expected));
  });
}
