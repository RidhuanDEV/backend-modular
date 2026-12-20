import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { dedicatedFrameworks, frameworkList } from "../src/frameworks.mjs";
import { frontends } from "../src/frontends.mjs";

const root = resolve(import.meta.dirname, "../..");
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
const git = (...args) => execFileSync("git", args, { cwd: root, timeout: 15000 });
const revision = /^[a-f0-9]{40}$/;
const registry = [...frameworkList, ...Object.values(dedicatedFrameworks), ...Object.values(frontends)];

export function installedSources(catalog) {
  const entries = [...catalog.frameworks, ...catalog.experimental, ...catalog.frontends];
  assert.equal(entries.length, registry.length);
  return registry.map(({ id }) => {
    const entry = entries.find(item => item.id === id);
    assert(entry, "Missing source " + id);
    return { id, source: entry.source, manifestSha256: entry.manifestSha256 };
  });
}

function checkCoverage(rows, descriptors, dedicated) {
  const expected = [];
  for (const descriptor of descriptors) {
    const profiles = ["minimal", "limited", "full"];
    if (dedicated || descriptor.guideCase.selection[0] !== "--preset") profiles.push("auth-rbac");
    if (dedicated) profiles.push("s3");
    for (const database of descriptor.providers) {
      for (const profile of profiles) expected.push([descriptor.id, database, profile]);
    }
  }
  const actual = rows.map(({ backend, database, profile, scaffold, runtime }) => {
    assert.equal(scaffold, "PASS");
    assert.equal(runtime, "NOT_RUN");
    return [backend, database, profile];
  });
  assert.deepEqual(actual.sort(), expected.sort(), "Incomplete or duplicate scaffold evidence");
}

export function pinnedSources() {
  const links = new Map();
  for (const entry of git("ls-tree", "-z", "HEAD").toString().split("\0")) {
    if (!entry.startsWith("160000 ")) continue;
    const [header, path] = entry.split("\t");
    links.set(path, header.split(" ")[2]);
  }
  assert.deepEqual([...links.keys()].sort(), registry.map(item => item.source).sort(), "Unexpected gitlinks");
  const keys = git("config", "--blob", "HEAD:.gitmodules", "--name-only", "--get-regexp", "^submodule[.].*[.](path|url)$")
    .toString().trimEnd().split("\n");
  const expectedKeys = registry.flatMap(({ source }) => ["submodule." + source + ".path", "submodule." + source + ".url"]);
  assert.deepEqual(keys.sort(), expectedKeys.sort(), "Unexpected submodule configuration");
  const config = key => git("config", "--blob", "HEAD:.gitmodules", "--get-all", key).toString().trimEnd();
  return registry.map(({ id, source }) => {
    assert.equal(config("submodule." + source + ".path"), source);
    const repository = config("submodule." + source + ".url");
    assert.match(repository, /^https:\/\/github\.com\/RidhuanDEV\/[\w.-]+\.git$/);
    const commit = links.get(source);
    assert.match(commit, revision);
    const snapshot = git("show", "HEAD:create-ridhuan-backend/templates/" + id + "/template-manifest.json");
    const manifest = JSON.parse(snapshot);
    assert.equal(manifest.id, id);
    assert.deepEqual(manifest.source, { repository, commit, dirty: false }, id + ": unpinned snapshot");
    return { id, source: manifest.source, manifestSha256: sha256(snapshot) };
  });
}

export function verifyCandidate({ archive, proof, pins, head, expectedCommit, version, approval }) {
  assert.match(head, revision);
  assert.equal(head, expectedCommit, "Checkout differs from workflow commit");
  const report = JSON.parse(proof);
  assert.equal(report.commit, head, "Quality evidence belongs to a different commit");
  assert.equal(report.version, version, "Package version changed");
  for (const pin of pins) assert.equal(pin.source.dirty, false, pin.id + ": development snapshot");
  assert.deepEqual(report.sources, pins, "Installed sources differ from pinned submodules");
  checkCoverage(report.cases, frameworkList, false);
  checkCoverage(report.rustCases ?? report.experimentalCases, Object.values(dedicatedFrameworks), true);
  const integrity = "sha512-" + createHash("sha512").update(archive).digest("base64");
  assert.equal(report.integrity, integrity, "Archive differs from tested package");
  const proofDigest = sha256(proof);
  if (approval !== undefined) {
    assert.equal(approval.proofDigest, proofDigest, "Package job evidence changed");
    assert.equal(approval.integrity, integrity, "Archive differs from approved candidate");
    assert.equal(approval.main, head, "main advanced during verification");
  }
  return proofDigest;
}

function file(path) {
  assert(lstatSync(path).isFile(), "Expected a regular file");
  return readFileSync(path);
}

function run() {
  const [mode, directory, evidence] = process.argv.slice(2);
  assert(["record", "publish"].includes(mode), "Unknown release gate");
  const version = JSON.parse(git("show", "HEAD:create-ridhuan-backend/package.json")).version;
  const name = "create-ridhuan-backend-" + version + ".tgz";
  assert.deepEqual(readdirSync(directory).filter(path => path.endsWith(".tgz")), [name], "Expected one versioned archive");
  const head = git("rev-parse", "HEAD").toString().trim();
  const result = verifyCandidate({
    archive: file(join(directory, name)), proof: file(evidence), pins: pinnedSources(), version, head,
    expectedCommit: process.env.GITHUB_SHA,
    approval: mode === "publish" ? {
      proofDigest: process.env.TESTED_PROOF_SHA256,
      integrity: process.env.EXPECTED_INTEGRITY,
      main: process.env.MAIN_SHA,
    } : undefined,
  });
  console.log(mode === "record" ? "proof_sha256=" + result : "Verified " + name + " at " + head);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) run();
