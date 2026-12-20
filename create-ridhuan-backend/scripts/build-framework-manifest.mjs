import { copyFile, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { deploymentOptions } from "../dist/deployment.js";
import { createHash } from "node:crypto";
import { defaultFramework, frameworks, dedicatedFrameworks } from "../dist/frameworks.mjs";
import { frontends } from "../dist/frontends.mjs";
import { featureCapabilities, readFeatureManifest, resolveFeatures } from "../dist/features.js";
import { readManifest } from "../dist/templates.js";
import { scaffoldAdapters } from "../dist/scaffold/adapters.js";
import { validateCatalog, validateFeaturePaths } from "./framework-catalog.mjs";

const root = resolve(import.meta.dirname, "..");
validateCatalog(frameworks);
await copyFile(join(root, "src/OBSERVER.md"), join(root, "dist/OBSERVER.md"));
const entries = [];
const experimental = [];
for (const entry of [...Object.values(frameworks), ...Object.values(dedicatedFrameworks)]) {
  const { id, label, aliases, defaultPort, guides, providers } = entry;
  const dedicated = Object.hasOwn(dedicatedFrameworks, id);
  if (!dedicated && typeof scaffoldAdapters[id] !== "function") throw new Error(id + ": missing scaffold adapter");
  const directory = join(root, "templates", id);
  const snapshot = await readManifest(directory, id);
  const manifest = await readFeatureManifest(directory);
  if (!manifest || !guides.every(file => Object.hasOwn(snapshot.files, file)) ||
      JSON.stringify(snapshot.databaseProviders) !== JSON.stringify(providers))
    throw new Error(id + ": snapshot and framework catalog disagree");
  validateFeaturePaths(entry, manifest.features, Object.keys(snapshot.files));
  const { features, presets } = featureCapabilities(manifest);
  resolveFeatures(features, manifest);
  const digest = createHash("sha256").update(await readFile(join(directory, "template-manifest.json"))).digest("hex");
  entries.push({ id, label, aliases, defaultPort, guides, providers, features, presets, deployments: deploymentOptions(features),
    requirements: snapshot.requirements, source: snapshot.source, manifestSha256: digest });
}

const pairs = [];
for (const { id, label, guides } of Object.values(frontends)) {
  const text = await readFile(join(root, "templates", id, "template-manifest.json"));
  const snapshot = JSON.parse(text);
  if (snapshot.id !== id || !Object.hasOwn(snapshot.files, "README.md"))
    throw new Error(id + ": invalid frontend snapshot");
  pairs.push({ id, label, guides, source: snapshot.source, manifestSha256: createHash("sha256").update(text).digest("hex") });
}

await writeFile(join(root, "dist/framework-manifest.json"),
  JSON.stringify({ schemaVersion: 1, defaultFramework, frameworks: entries, experimental, frontends: pairs }, null, 2) + "\n");
