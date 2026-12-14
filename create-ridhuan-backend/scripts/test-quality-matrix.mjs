import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { digest, qualityPlan, verifyRuntime, rustScaffolds, verifyRustRuntime } from "./quality-matrix.mjs";
import { installedSources } from "./release-gate.mjs";
import { verifyEvidence } from "./verify-runtime-evidence.mjs";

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


const rustExpected = { ...expected, experimentalCases: rustScaffolds() };
function rustReport() {
  return {
    run: "20261213000000-abcdef", integrity: expected.integrity, servicesStopped: true, storage: 2, smtp: 2, otlp: 3,
    cases: rustExpected.experimentalCases.map(({ profile, database }) => ({ profile, provider: database, status: "PASS" })).reverse(),
  };
}
test("accept ten Rust cases independently of execution order", () => verifyRustRuntime(rustReport(), rustExpected));

function evidence() {
  const commit = "a".repeat(40);
  const archive = Buffer.from("candidate");
  const integrity = digest(archive);
  const proof = { ...rustExpected, commit, integrity, sources: installedSources(catalog),
    cases: cases.map(row => ({ ...row, scaffold: "PASS", runtime: "NOT_RUN" })) };
  const final = { ...fixture(), integrity };
  const prior = { ...fixture(), integrity, runId: "20261211000000-bbbbbb", failureCount: 1 };
  prior.cases.pop();
  prior.cases[0].status = "FAIL";
  const files = { proof, final, prior, rust: { ...rustReport(), integrity } };
  const read = async path => path === "archive" ? archive : Buffer.from(JSON.stringify(files[path]));
  return { files, run: (...flags) => verifyEvidence([commit, "archive", "proof", ...flags], read) };
}

function timedEvidence() {
  const fixture = evidence();
  for (const row of fixture.files.final.cases) {
    row.diagnostics = { schemaVersion: 1, attempts: 3, retries: { refused: 1, "http-503": 1 },
      outcome: "ready", readyMs: 501, probeMs: 520, httpRequests: 3, maxHttpMs: 12 };
  }
  for (const row of fixture.files.rust.cases) {
    row.scriptMs = row.profile === "minimal" ? { smoke: 12, modules: 300 } : { modules: 30 };
  }
  return fixture;
}

test("timings are opt-in and belong to the final attempt only", async () => {
  const { files, run } = timedEvidence();
  files.final.cases[0].diagnostics.extra = "private";
  const plain = await run("prior", "final", "--rust", "rust");
  assert(!plain.includes("Final attempt timings"));
  const args = ["prior", "final", "--rust", "rust", "--timings"];
  const report = await run(...args, "--json");
  assert(!report.includes("private"));
  const { timings } = JSON.parse(report);
  assert.equal(timings.stable.length, 52);
  assert.equal(timings.rust.length, 10);
  assert.match(await run(...args), /Rust script wall time/);
  await assert.rejects(evidence().run("final", "--timings"), /Missing runtime diagnostics/);
});

for (const [name, change] of Object.entries({
  deadline: d => { d.outcome = "deadline"; },
  "too many attempts": d => { d.attempts = 361; d.readyMs = 90000; d.probeMs = 91000; d.retries = { timeout: 360 }; },
  "impossible retry": d => { d.readyMs = 499; },
  "wrong count": d => { d.attempts = 2; },
  "invalid duration": d => { d.maxHttpMs = -1; },
  "untrusted label": d => { d.retries = { "http-503\nprivate": 2 }; },
  "success as retry": d => { d.retries = { "http-200": 2 }; },
  "missing request": d => { d.httpRequests = 2; },
})) {
  test("reject timing evidence with " + name, async () => {
    const { files, run } = timedEvidence();
    change(files.final.cases[0].diagnostics);
    await assert.rejects(run("final", "--timings"));
  });
}

test("reject missing Rust smoke timing", async () => {
  const { files, run } = timedEvidence();
  delete files.rust.cases.find(row => row.profile === "minimal").scriptMs.smoke;
  await assert.rejects(run("final", "--timings", "--rust", "rust"), /Incomplete Rust timings/);
});

test("retain stable-only Markdown and older proofs without sources", async () => {
  const { run, files } = evidence();
  delete files.proof.sources;
  delete files.proof.experimentalCases;
  assert.match(await run("final"), /Verified 52 cases on the final attempt/);
  await assert.rejects(run("final", "--rust", "rust"));
});

test("count only final coverage and retain retry history without claiming publication", async () => {
  const { run } = evidence();
  const result = JSON.parse(await run("prior", "final", "--rust", "rust", "--json"));
  assert.equal(result.verifiedCases, 62);
  assert.equal(result.publication, null);
  assert.equal(result.rust.passed, 10);
  assert.deepEqual(result.attempts.map(item => item.counts), [
    { PASS: 50, FAIL: 1, NOT_RUN: 1 }, { PASS: 52, FAIL: 0, NOT_RUN: 0 },
  ]);
});

test("reject reversed retries, incomplete final runs and invalid option combinations", async () => {
  const { files, run } = evidence();
  await assert.rejects(run("final", "prior"), /chronological/);
  await assert.rejects(run("final", "final"), /Repeated run/);
  await assert.rejects(run("prior"));
  await assert.rejects(run("final", "--rust", "rust", "--rust", "rust"), /Duplicate option/);
  await assert.rejects(run("final", "--published", "report"), /Publication requires/);
  await assert.rejects(run("final", "--json", "--unknown"));
  delete files.proof.version;
  delete files.final.version;
  await assert.rejects(run("final"), /Missing package version/);
});
for (const [name, change] of Object.entries({
  duplicate: r => { r.cases[0] = r.cases[1]; },
  skipped: r => { r.cases[0].status = "NOT_RUN"; },
  missing: r => { r.cases.pop(); },
  archive: r => { r.integrity = "other"; },
  teardown: r => { r.servicesStopped = false; },
  storage: r => { r.storage = 0; },
  email: r => { r.smtp = 0; },
  telemetry: r => { r.otlp = 1; },
  run: r => { r.run = "../invalid"; },
})) {
  test("reject Rust " + name, () => {
    const report = rustReport();
    change(report);
    assert.throws(() => verifyRustRuntime(report, rustExpected));
  });
}
