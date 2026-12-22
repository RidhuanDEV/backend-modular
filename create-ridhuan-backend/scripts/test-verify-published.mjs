import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { pinnedSources } from "./release-gate.mjs";
import { reconcilePublication, signatureAudit, verifyDistribution, verifyProvenance, verifyTemplate } from "./verify-published.mjs";

const version = "2.0.0";
const name = "create-ridhuan-backend";
const registry = "https://registry.npmjs.org/";
const repository = "https://github.com/RidhuanDEV/backend-modular";
const provenance = "https://slsa.dev/provenance/v1";
const digest = createHash("sha512").update("reviewed tarball").digest();
const integrity = "sha512-" + digest.toString("base64");
const tarball = registry + name + "/-/" + name + "-" + version + ".tgz";
const target = { version, commit: "a".repeat(40), integrity, run: "123", attempt: "2" };
const workflow = repository + "/actions/runs/123/attempts/2";

const sources = [{ id: "rust", manifestSha256: "e".repeat(64) }];
const publication = { ...target, latest: version, workflow, sources, filesVerified: 100,
  registryInstall: "PASS", signatureAudit: "PASS", provenance: "PASS", npmAudit: "PASS" };

test("match published evidence to the reviewed archive and publishing attempt", () => {
  assert.equal(reconcilePublication(publication, target, sources, 100), workflow);
});
for (const [key, value] of Object.entries({
  integrity: "different archive", commit: "b".repeat(40), version: "1.8.8", latest: "1.8.8",
  run: "456", attempt: "1", workflow: workflow + "0", filesVerified: 99, sources: [],
  registryInstall: "FAIL", signatureAudit: undefined, provenance: "NOT_RUN", npmAudit: false,
})) {
  test("reject inconsistent published " + key, () => {
    assert.throws(() => reconcilePublication({ ...publication, [key]: value }, target, sources, 100));
  });
}

function fixture() {
  const statement = {
    _type: "https://in-toto.io/Statement/v1", predicateType: provenance,
    subject: [{ name: "pkg:npm/" + name + "@" + version, digest: { sha512: digest.toString("hex") } }],
    predicate: {
      buildDefinition: {
        externalParameters: { workflow: { repository, path: ".github/workflows/cli-templates.yml", ref: "refs/heads/main" } },
        resolvedDependencies: [{ uri: "git+" + repository + "@refs/heads/main", digest: { gitCommit: target.commit } }],
      },
      runDetails: { metadata: { invocationId: workflow } },
    },
  };
  return {
    target: { ...target }, statement,
    metadata: { name, version, "dist-tags": { latest: version },
      dist: { integrity, tarball, signatures: [{}], attestations: { provenance: { predicateType: provenance } } } },
    locked: { version, integrity, resolved: tarball },
    audit: { invalid: [], missing: [], verified: [{ name, version, location: "node_modules/" + name, registry,
      attestationBundles: [{ predicateType: provenance, bundle: { dsseEnvelope: {} } }] }] },
  };
}

function check(data) {
  const { metadata, locked, target, audit, statement } = data;
  const envelope = audit.verified[0]?.attestationBundles[0]?.bundle.dsseEnvelope;
  if (envelope) envelope.payload = Buffer.from(JSON.stringify(statement)).toString("base64");
  verifyDistribution(metadata, locked, target);
  return verifyProvenance(audit, target);
}

test("bind the exact registry version to the original publish attempt", () => {
  assert.equal(check(fixture()), workflow);
});

for (const [label, change] of Object.entries({
  "floating tag": f => { f.target.version = "latest"; },
  "partial version": f => { f.target.version = "2.0"; },
  "noncanonical digest": f => { f.target.integrity += " "; },
  "wrong tag": f => { f.metadata["dist-tags"].latest = "2.0.1"; },
  "registry URL": f => { f.metadata.dist.tarball += ".other"; },
  "registry digest": f => { f.metadata.dist.integrity = "other"; },
  "missing signatures": f => { f.metadata.dist.signatures = []; },
  "lockfile URL": f => { f.locked.resolved = "file:local"; },
  "lockfile integrity": f => { f.locked.integrity = "other"; },
  "unverified root": f => { f.audit.verified = []; },
  "ambiguous root": f => { f.audit.verified.push(f.audit.verified[0]); },
  "transitive package": f => { f.audit.verified[0].location = "node_modules/other/node_modules/" + name; },
  "missing signature": f => { f.audit.missing.push({ name }); },
  "invalid signature": f => { f.audit.invalid.push({ name }); },
  "missing provenance": f => { f.audit.verified[0].attestationBundles = []; },
  "duplicate provenance": f => { const bundles = f.audit.verified[0].attestationBundles; bundles.push(bundles[0]); },
  "wrong predicate": f => { f.statement.predicateType = "other"; },
  "other subject": f => { f.statement.subject[0].name += "-other"; },
  "subject digest": f => { f.statement.subject[0].digest.sha512 = "b".repeat(128); },
  "wrong branch": f => { f.statement.predicate.buildDefinition.externalParameters.workflow.ref = "refs/heads/dev"; },
  "other workflow": f => { f.statement.predicate.buildDefinition.externalParameters.workflow.path = "other.yml"; },
  "fork": f => { f.statement.predicate.buildDefinition.externalParameters.workflow.repository += "-fork"; },
  "changed source": f => { f.statement.predicate.buildDefinition.resolvedDependencies[0].digest.gitCommit = "b".repeat(40); },
  "different run": f => { f.target.run = "124"; },
  "different attempt": f => { f.target.attempt = "3"; },
  "zero attempt": f => { f.target.attempt = "0"; },
})) {
  test("reject " + label, () => {
    const data = fixture();
    change(data);
    assert.throws(() => check(data));
  });
}

test("retry a delayed attestation but never retry an invalid signature", async () => {
  let calls = 0;
  const fail = code => { throw Object.assign(new Error("fixture"), { code }); };
  const waits = [];
  const response = await signatureAudit(() => ++calls === 1 ? fail("E404") : "{}", ms => waits.push(ms));
  assert.deepEqual(response, {});
  assert.deepEqual(waits, [5000]);
  await assert.rejects(signatureAudit(() => fail("EINTEGRITY"), ms => waits.push(ms)));
  assert.deepEqual(waits, [5000]);
  await assert.rejects(signatureAudit(() => fail("ETIMEDOUT"), ms => waits.push(ms)));
  assert.deepEqual(waits, [5000, 5000, 10000]);
});

test("every bundled template passes the check that runs after publishing", () => {
  const templates = join(import.meta.dirname, "../templates");
  for (const pin of pinnedSources()) assert(verifyTemplate(join(templates, pin.id), pin) > 0, pin.id);
});
