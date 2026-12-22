import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, mkdtempSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { join, parse } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { frontends } from "../src/frontends.mjs";
import { installedSources, pinnedSources } from "./release-gate.mjs";

const name = "create-ridhuan-backend";
const registry = "https://registry.npmjs.org/";
const repository = "https://github.com/RidhuanDEV/backend-modular";
const provenance = "https://slsa.dev/provenance/v1";
const location = "node_modules/" + name;
const hash = bytes => createHash("sha256").update(bytes).digest("hex");

function regular(path) {
  assert(lstatSync(path).isFile(), "Expected a regular file");
  return readFileSync(path);
}

function directory(path) {
  assert(lstatSync(path).isDirectory(), "Expected an unlinked directory");
  return readdirSync(path, { withFileTypes: true });
}

function validateTarget(target) {
  assert.match(target.version, /^(0|[1-9][0-9]*)[.](0|[1-9][0-9]*)[.](0|[1-9][0-9]*)$/);
  assert.match(target.commit, /^[a-f0-9]{40}$/);
  assert.match(target.run, /^[1-9][0-9]*$/);
  assert.match(target.attempt, /^[1-9][0-9]*$/);
  assert.match(target.integrity, /^sha512-[A-Za-z0-9+/]{86}==$/);
  const digest = Buffer.from(target.integrity.slice(7), "base64");
  assert.equal("sha512-" + digest.toString("base64"), target.integrity);
  return digest.toString("hex");
}

function workflowUrl(target) {
  return repository + "/actions/runs/" + target.run + "/attempts/" + target.attempt;
}

export function reconcilePublication(report, target, sources, fileCount) {
  validateTarget(target);
  for (const key of ["version", "commit", "integrity", "run", "attempt"]) {
    assert.equal(report[key], target[key], "Publication mismatch for " + key);
  }
  assert.equal(report.latest, target.version);
  assert.equal(report.workflow, workflowUrl(target));
  assert.deepEqual(report.sources, sources);
  assert(Number.isSafeInteger(fileCount) && fileCount > 0);
  assert.equal(report.filesVerified, fileCount);
  for (const key of ["registryInstall", "signatureAudit", "provenance", "npmAudit"]) {
    assert.equal(report[key], "PASS", "Missing publication check " + key);
  }
  return report.workflow;
}

export function verifyProvenance(audit, target) {
  const sha512 = validateTarget(target);
  assert.deepEqual(audit.invalid, []);
  assert.deepEqual(audit.missing, []);
  const entries = audit.verified.filter(entry => entry.name === name && entry.location === location);
  assert.equal(entries.length, 1, "Expected one verified direct package");
  const [entry] = entries;
  assert.equal(entry.registry, registry);
  assert.equal(entry.version, target.version);
  const matches = entry.attestationBundles.filter(bundle => bundle.predicateType === provenance);
  assert.equal(matches.length, 1, "Expected verified SLSA provenance");
  const envelope = matches[0].bundle.dsseEnvelope;
  const statement = JSON.parse(Buffer.from(envelope.payload, "base64").toString("utf8"));
  assert.equal(statement._type, "https://in-toto.io/Statement/v1");
  assert.equal(statement.predicateType, provenance);
  assert.deepEqual(statement.subject, [{ name: "pkg:npm/" + name + "@" + target.version, digest: { sha512 } }]);
  const { buildDefinition, runDetails } = statement.predicate;
  assert.deepEqual(buildDefinition.externalParameters.workflow, {
    ref: "refs/heads/main", repository, path: ".github/workflows/cli-templates.yml",
  });
  const inputs = buildDefinition.resolvedDependencies.filter(item => item.uri === "git+" + repository + "@refs/heads/main");
  assert.equal(inputs.length, 1);
  assert.equal(inputs[0].digest.gitCommit, target.commit);
  const workflow = workflowUrl(target);
  assert.equal(runDetails.metadata.invocationId, workflow);
  return workflow;
}

export function verifyDistribution(metadata, locked, target) {
  validateTarget(target);
  const tarball = registry + name + "/-/" + name + "-" + target.version + ".tgz";
  assert.equal(metadata.name, name);
  assert.equal(metadata.version, target.version);
  assert.equal(metadata["dist-tags"].latest, target.version);
  assert.equal(metadata.dist.tarball, tarball);
  assert.equal(metadata.dist.integrity, target.integrity);
  assert(Array.isArray(metadata.dist.signatures) && metadata.dist.signatures.length > 0, "Missing registry signature");
  assert.equal(metadata.dist.attestations.provenance.predicateType, provenance);
  assert.equal(locked.version, target.version);
  assert.equal(locked.resolved, tarball);
  assert.equal(locked.integrity, target.integrity);
}

export function verifyTemplates(root, pins) {
  const templates = join(root, "templates");
  const entries = directory(templates);
  assert(entries.every(entry => entry.isDirectory()));
  assert.deepEqual(entries.map(entry => entry.name).sort(), pins.map(pin => pin.id).sort());
  directory(join(root, "dist"));
  const catalog = JSON.parse(regular(join(root, "dist/framework-manifest.json")));
  assert.deepEqual(installedSources(catalog), pins, "Registry catalog differs from the release commit");
  return pins.reduce((total, pin) => total + verifyTemplate(join(templates, pin.id), pin), 0);
}

export function verifyTemplate(folder, { id, source, manifestSha256 }) {
  directory(folder);
  const bytes = regular(join(folder, "template-manifest.json"));
  assert.equal(hash(bytes), manifestSha256, id + ": manifest checksum changed");
  const manifest = JSON.parse(bytes);
  assert.equal(manifest.id, id);
  assert.equal(manifest.schemaVersion, 2);
  assert.equal(source.dirty, false);
  assert.deepEqual(manifest.source, source);
  const files = new Map();
  function walk(path, prefix) {
    for (const entry of directory(path)) {
      const file = join(path, entry.name);
      const key = prefix + entry.name;
      if (entry.isDirectory()) walk(file, key + "/");
      else if (key !== "template-manifest.json") files.set(key, hash(regular(file)));
    }
  }
  walk(folder, "");
  // Backends explain their modules in a guidebook, frontends in the architecture guide.
  const guides = ["AGENTS.md", "CLAUDE.md", Object.hasOwn(frontends, id) ? "docs/ARCHITECTURE.md" : "docs/GUIDEBOOK.md"];
  for (const guide of guides) assert(files.has(guide), id + ": " + guide);
  assert.deepEqual([...files.keys()].sort(), Object.keys(manifest.files).sort(), id + ": unexpected file inventory");
  for (const [file, digest] of files) assert.equal(digest, manifest.files[file], id + "/" + file);
  return files.size;
}

function npm(cwd, args) {
  const result = spawnSync("npm", [...args, "--registry=" + registry, "--ignore-scripts", "--fetch-retries=1", "--fetch-timeout=25000"], {
    cwd, shell: false, encoding: "utf8", timeout: 150000, maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error || result.status !== 0) {
    let code = result.error?.code;
    if (!code && result.stdout) {
      try {
        code = JSON.parse(result.stdout).error?.code;
      } catch {
        code = undefined;
      }
    }
    const error = new Error("npm " + args[0] + " failed with exit status " + result.status);
    error.code = code;
    throw error;
  }
  return result.stdout;
}

export async function signatureAudit(read, wait = delay) {
  for (let attempt = 1; ; attempt++) {
    try {
      return JSON.parse(read());
    } catch (error) {
      if (attempt >= 3 || !["E404", "ETIMEDOUT", "EAI_AGAIN", "ECONNRESET", "E502", "E503", "E504"].includes(error.code))
        throw error;
      await wait(5000 * attempt);
    }
  }
}

async function registryMetadata(cwd, spec, version) {
  // npm processes a new version before it can be installed. That took 12 minutes for 2.1.1.
  const attempts = 80;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const value = JSON.parse(npm(cwd, ["view", spec, "--json", "--prefer-online"]));
      if (value["dist-tags"]?.latest === version && value.dist?.attestations?.provenance) return value;
    } catch (error) {
      if (attempt === attempts) throw error;
    }
    if (attempt < attempts) await delay(15000);
  }
  throw new Error("The requested latest version and provenance are unavailable");
}

export async function verifyPublished(target, pins, temporaryRoot) {
  validateTarget(target);
  const base = realpathSync(temporaryRoot);
  assert.notEqual(base, parse(base).root);
  const cwd = mkdtempSync(join(base, "registry-consumer-"));
  writeFileSync(join(cwd, "package.json"), '{"private":true}\n', { flag: "wx" });
  const spec = name + "@" + target.version;
  const metadata = await registryMetadata(cwd, spec, target.version);
  assert.equal(metadata.dist.integrity, target.integrity, "Registry differs from the reviewed archive");
  npm(cwd, ["install", spec, "--save-exact", "--no-audit", "--no-fund", "--prefer-online"]);
  const lock = JSON.parse(regular(join(cwd, "package-lock.json")));
  verifyDistribution(metadata, lock.packages[location], target);
  const audit = await signatureAudit(() => npm(cwd, ["audit", "signatures", "--include-attestations", "--json", "--prefer-online"]));
  const workflow = verifyProvenance(audit, target);
  const root = join(cwd, location);
  directory(join(cwd, "node_modules"));
  directory(root);
  const pkg = JSON.parse(regular(join(root, "package.json")));
  assert.equal(pkg.name, name);
  assert.equal(pkg.version, target.version);
  const filesVerified = verifyTemplates(root, pins);
  const advisories = JSON.parse(npm(cwd, ["audit", "--omit=dev", "--json"]));
  assert.equal(advisories.metadata.vulnerabilities.total, 0);
  return { ...target, workflow, filesVerified, sources: pins, latest: metadata["dist-tags"].latest,
    registryInstall: "PASS", signatureAudit: "PASS", provenance: "PASS", npmAudit: "PASS" };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url)));
  const report = await verifyPublished({
    version, commit: process.env.GITHUB_SHA, integrity: process.env.EXPECTED_INTEGRITY,
    run: process.env.GITHUB_RUN_ID, attempt: process.env.PUBLISH_ATTEMPT,
  }, pinnedSources(), process.env.RUNNER_TEMP);
  writeFileSync("published-evidence.json", JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
  console.log(name + "@" + version + ": " + report.filesVerified + " template files verified");
}
