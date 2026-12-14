import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { resolve } from "node:path";
import { digest, qualityPlan, verifyRuntime, verifyRustRuntime } from "./quality-matrix.mjs";
import { installedSources, pinnedSources, verifyCandidate } from "./release-gate.mjs";
import { reconcilePublication, verifyTemplates } from "./verify-published.mjs";

function duration(value) {
  assert(Number.isSafeInteger(value) && value >= 0, "Expected nonnegative integer milliseconds");
  return value;
}

function stableTimings({ backend, database, profile, diagnostics }) {
  assert.equal(diagnostics?.schemaVersion, 1, "Missing runtime diagnostics");
  const { attempts, retries, outcome, readyMs, probeMs, httpRequests, maxHttpMs } = diagnostics;
  assert.equal(outcome, "ready");
  assert(Number.isSafeInteger(attempts) && attempts > 0 && attempts <= 360);
  assert(Number.isSafeInteger(httpRequests) && httpRequests >= 3);
  assert(duration(readyMs) <= duration(probeMs) && duration(maxHttpMs) <= probeMs - readyMs + 1);
  assert(readyMs >= (attempts - 1) * 250, "Readiness duration shorter than retry intervals");
  assert(retries && typeof retries === "object" && !Array.isArray(retries));
  let total = 0;
  for (const [reason, count] of Object.entries(retries)) {
    assert(["timeout", "refused", "invalid-response", "transport"].includes(reason) ||
      (/^http-[1-5][0-9]{2}$/.test(reason) && reason !== "http-200"), "Unexpected retry label");
    assert(Number.isSafeInteger(count) && count > 0);
    total += count;
  }
  assert.equal(total, attempts - 1, "Inconsistent readiness retry count");
  return { backend, database, profile, readyMs, attempts, retries, probeMs, httpRequests, maxHttpMs };
}

function rustTimings({ provider, profile, scriptMs }) {
  const scripts = profile === "minimal" ? ["modules", "smoke"] : ["modules"];
  assert.deepEqual(Object.keys(scriptMs ?? {}).sort(), scripts, "Incomplete Rust timings");
  for (const name of scripts) duration(scriptMs[name]);
  return { database: provider, profile, scriptMs };
}

export async function verifyEvidence(args, read = readFile) {
  const { positionals, values, tokens } = parseArgs({
    args, allowPositionals: true, tokens: true,
    options: { rust: { type: "string" }, published: { type: "string" }, timings: { type: "boolean" },
      run: { type: "string" }, attempt: { type: "string" }, json: { type: "boolean" } },
  });
  const options = tokens.filter(token => token.kind === "option");
  assert.equal(options.length, Object.keys(values).length, "Duplicate option");
  const [sha, archive, quality, ...attempts] = positionals;
  const rustFile = values.rust;
  if (values.published !== undefined || values.run !== undefined || values.attempt !== undefined) {
    assert(rustFile && values.published && values.run && values.attempt,
      "Publication requires --rust, --published, --run and --attempt");
  }
  assert(attempts.length, "Expected commit, tarball, quality.json and chronological runtime evidence files");
  const proof = await read(quality);
  const expected = JSON.parse(proof);
  const tarball = await read(archive);
  assert.match(sha, /^[0-9a-f]{40}$/);
  assert.equal(expected.commit, sha);
  assert(typeof expected.version === "string" && expected.version.trim(), "Missing package version");
  assert.equal(expected.integrity, digest(tarball));
  const catalog = JSON.parse(await readFile(new URL("../dist/framework-manifest.json", import.meta.url)));
  if (rustFile !== undefined || Object.hasOwn(expected, "sources")) {
    assert.deepEqual(expected.sources, installedSources(catalog), "Quality evidence differs from the built catalog");
  }
  const plan = qualityPlan(catalog);
  assert.deepEqual(expected.cases, plan.map(row => ({ ...row, scaffold: "PASS", runtime: "NOT_RUN" })));
  const seen = new Set();
  const lines = ["# Quality evidence\n\n" + sha + "\n\n" + expected.integrity,
    "\n| Attempt | Backend | Database | Profile | Scaffold guides | Runtime |\n| --- | --- | --- | --- | --- | --- |"];
  const summary = { schemaVersion: 1, version: expected.version, commit: sha, integrity: expected.integrity,
    qualityDigest: digest(proof), attempts: [], rust: null, publication: null, verifiedCases: plan.length };
  for (const path of attempts) {
    const bytes = await read(path);
    const report = JSON.parse(bytes);
    assert.match(report.runId, /^\d{14}-[a-f0-9]{6}$/);
    assert(!seen.has(report.runId), "Repeated run ID");
    const previous = summary.attempts.at(-1);
    assert(!previous || previous.run.slice(0, 14) <= report.runId.slice(0, 14), "Expected chronological run IDs");
    seen.add(report.runId);
    assert.equal(report.integrity, expected.integrity);
    assert.equal(report.version, expected.version);
    assert.equal(report.source, "tarball");
    assert.equal(report.fixtureServicesStopped, true);
    const final = seen.size === attempts.length;
    if (final) {
      verifyRuntime(report, expected);
      if (values.timings) summary.timings = { stable: report.cases.map(stableTimings) };
    }
    const counts = { PASS: 0, FAIL: 0, NOT_RUN: 0 };
    for (const row of plan) {
      const matches = report.cases.filter(entry => row.backend === entry.backend &&
        row.database === entry.database && row.profile === entry.profile);
      const status = matches.length === 0 ? "NOT_RUN" :
        matches.length === 1 && matches[0].status === "PASS" ? "PASS" : "FAIL";
      counts[status]++;
      lines.push(`| ${report.runId} | ${row.backend} | ${row.database} | ${row.profile} | PASS | ${status} |`);
    }
    summary.attempts.push({ run: report.runId, digest: digest(bytes), final, counts });
  }
  if (rustFile !== undefined) {
    const bytes = await read(rustFile);
    const rust = JSON.parse(bytes);
    verifyRustRuntime(rust, expected);
    if (values.timings) summary.timings.rust = rust.cases.map(rustTimings);
    summary.rust = { run: rust.run, digest: digest(bytes), passed: rust.cases.length };
    summary.verifiedCases += rust.cases.length;
    for (const row of rust.cases) {
      lines.push(`| ${rust.run} | rust | ${row.provider} | ${row.profile} | PASS | PASS |`);
    }
    lines.push("\nVerified " + summary.verifiedCases + " cases including stable Rust.");
  } else {
    lines.push("\nVerified " + plan.length + " cases on the final attempt. Rust is checked separately in the Rust runtime matrix.");
  }
  if (values.timings) {
    lines.push("\n## Final attempt timings\n",
      "| Backend | Database | Profile | Ready (ms) | Attempts | Slowest subsequent HTTP (ms) |",
      "| --- | --- | --- | ---: | ---: | ---: |");
    for (const row of summary.timings.stable) {
      lines.push(`| ${row.backend} | ${row.database} | ${row.profile} | ${row.readyMs} | ${row.attempts} | ${row.maxHttpMs} |`);
    }
    if (summary.timings.rust) {
      lines.push("\n### Rust script wall time\n", "| Database | Profile | Modules (ms) | Smoke (ms) |",
        "| --- | --- | ---: | ---: |");
      for (const { database, profile, scriptMs } of summary.timings.rust) {
        lines.push(`| ${database} | ${profile} | ${scriptMs.modules} | ${scriptMs.smoke ?? "NOT_RUN"} |`);
      }
    }
  }
  if (values.published) {
    const root = resolve(import.meta.dirname, "..");
    const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, timeout: 15000, encoding: "utf8" }).trim();
    const pins = pinnedSources();
    const { version } = JSON.parse(execFileSync("git", ["show", head + ":create-ridhuan-backend/package.json"],
      { cwd: root, timeout: 15000 }));
    verifyCandidate({ archive: tarball, proof, pins, head, expectedCommit: sha, version });
    const bytes = await read(values.published);
    const workflow = reconcilePublication(JSON.parse(bytes), {
      version, commit: sha, integrity: expected.integrity, run: values.run, attempt: values.attempt,
    }, pins, verifyTemplates(root, pins));
    summary.publication = { workflow, digest: digest(bytes) };
    lines.push("\nPublication evidence matches " + workflow);
  }
  return values.json ? JSON.stringify(summary, null, 2) : lines.join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(await verifyEvidence(process.argv.slice(2)));
}
