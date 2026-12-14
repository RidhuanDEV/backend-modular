import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { digest, qualityPlan } from "./quality-matrix.mjs";
import { installedSources, verifyCandidate } from "./release-gate.mjs";

const catalog = JSON.parse(await readFile(new URL("../dist/framework-manifest.json", import.meta.url)));
const head = "a".repeat(40);
const version = "1.2.3";
const archive = Buffer.from("test package");
const pass = row => ({ ...row, scaffold: "PASS", runtime: "NOT_RUN" });

function fixture() {
  const sources = structuredClone(installedSources(catalog));
  for (const row of sources) row.source.dirty = false;
  const experimentalCases = ["postgresql", "mysql"].flatMap(database =>
    ["minimal", "auth-rbac", "limited", "full", "s3"].map(profile =>
      pass({ backend: "rust", database, profile })));
  const report = { integrity: digest(archive), commit: head, sources, version,
    cases: qualityPlan(catalog).map(pass), experimentalCases };
  const proof = Buffer.from(JSON.stringify(report));
  const proofDigest = createHash("sha256").update(proof).digest("hex");
  return { archive, proof, pins: structuredClone(sources), version, head, expectedCommit: head,
    approval: { main: head, integrity: report.integrity, proofDigest } };
}

test("one reviewed archive, eight sources, 52 stable and 10 experimental scaffolds", () => {
  const input = fixture();
  const report = JSON.parse(input.proof);
  assert.equal(report.cases.length, 52);
  assert.equal(report.experimentalCases.length, 10);
  assert.equal(input.pins.length, 8);
  assert.equal(verifyCandidate(input), input.approval.proofDigest);
  assert.equal(verifyCandidate({ ...input, approval: undefined }), input.approval.proofDigest);
});

for (const [name, change] of Object.entries({
  "development pin": c => { c.pins[0].source.dirty = true; },
  "different checkout": c => { c.expectedCommit = "b".repeat(40); },
  "malformed revision": c => { c.head = c.expectedCommit = "abcd"; },
  "main moved": c => { c.approval.main = "b".repeat(40); },
  "missing main": c => { delete c.approval.main; },
  "missing approval": c => { delete c.approval.integrity; },
  "changed archive": c => { c.archive = Buffer.from("other"); },
  "changed quality artifact": c => { c.proof = Buffer.concat([c.proof, Buffer.from(" ")]); },
  "mismatched version": c => { c.version = "2.0.0"; },
  "wrong approved integrity": c => { c.approval.integrity = digest(Buffer.from("other")); },
})) {
  test("reject " + name, () => {
    const input = fixture();
    change(input);
    assert.throws(() => verifyCandidate(input));
  });
}

for (const [name, change] of Object.entries({
  "foreign report": r => { r.commit = "b".repeat(40); },
  "missing Rust": r => { r.sources.pop(); },
  "duplicate source": r => { r.sources[1] = r.sources[0]; },
  "other repository": r => { r.sources[0].source.repository += "-fork"; },
  "different gitlink": r => { r.sources[0].source.commit = "0".repeat(40); },
  "different manifest": r => { r.sources.at(-1).manifestSha256 = "0".repeat(64); },
  "dirty flag mismatch": r => { r.sources[0].source.dirty = !r.sources[0].source.dirty; },
  "missing case": r => { r.cases.pop(); },
  "repeated profile": r => { r.experimentalCases[0] = r.experimentalCases[1]; },
  "untested scaffold": r => { r.experimentalCases[3].scaffold = "NOT_RUN"; },
  "false runtime pass": r => { r.cases[0].runtime = "PASS"; },
})) {
  test("reject " + name + " before upload", () => {
    const input = fixture();
    const report = JSON.parse(input.proof);
    delete input.approval;
    change(report);
    input.proof = Buffer.from(JSON.stringify(report));
    assert.throws(() => verifyCandidate(input));
  });
}
