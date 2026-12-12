import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { digest, qualityPlan, verifyRuntime } from "./quality-matrix.mjs";

const [sha, archive, quality, ...attempts] = process.argv.slice(2);
assert(attempts.length, "Expected commit, tarball, quality.json and chronological runtime evidence files");
const json = async path => JSON.parse(await readFile(path, "utf8"));
const expected = await json(quality);
assert.match(sha, /^[0-9a-f]{40}$/);
assert.equal(expected.commit, sha);
assert.equal(expected.integrity, digest(await readFile(archive)));
const catalog = await json(new URL("../dist/framework-manifest.json", import.meta.url));
const plan = qualityPlan(catalog);
assert.deepEqual(expected.cases, plan.map(row => ({ ...row, scaffold: "PASS", runtime: "NOT_RUN" })));
const seen = new Set();
console.log("# Quality evidence\n\n" + sha + "\n\n" + expected.integrity);
console.log("\n| Attempt | Backend | Database | Profile | Scaffold guides | Runtime |\n| --- | --- | --- | --- | --- | --- |");
for (const path of attempts) {
  const report = await json(path);
  assert.match(report.runId, /^\d{14}-[a-f0-9]{6}$/);
  assert(!seen.has(report.runId));
  seen.add(report.runId);
  assert.equal(report.integrity, expected.integrity);
  assert.equal(report.version, expected.version);
  assert.equal(report.source, "tarball");
  assert.equal(report.fixtureServicesStopped, true);
  if (seen.size === attempts.length) verifyRuntime(report, expected);
  for (const row of plan) {
    const matches = report.cases.filter(entry => row.backend === entry.backend &&
      row.database === entry.database && row.profile === entry.profile);
    const status = matches.length === 0 ? "NOT_RUN" :
      matches.length === 1 && matches[0].status === "PASS" ? "PASS" : "FAIL";
    console.log(`| ${report.runId} | ${row.backend} | ${row.database} | ${row.profile} | PASS | ${status} |`);
  }
}
console.log("\nVerified " + plan.length + " cases on the final attempt. Rust is checked separately in rust-pilot.");
