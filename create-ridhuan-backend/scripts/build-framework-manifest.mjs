import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { defaultFramework, frameworks } from "../dist/frameworks.mjs";
import { FEATURE_PRESETS, readFeatureManifest, resolveFeatures } from "../dist/features.js";
import { readManifest } from "../dist/templates.js";
import { scaffoldAdapters } from "../dist/scaffold/adapters.js";
import { validateCatalog, validateFeaturePaths } from "./framework-catalog.mjs";

const root = resolve(import.meta.dirname, "..");
validateCatalog(frameworks);
const entries = [];
for (const entry of Object.values(frameworks)) {
  const { id, label, aliases, defaultPort, guides, providers } = entry;
  if (typeof scaffoldAdapters[id] !== "function") throw new Error(id + ": missing scaffold adapter");
  const directory = join(root, "templates", id);
  const snapshot = await readManifest(directory, id);
  const manifest = await readFeatureManifest(directory);
  if (!manifest || !guides.every(file => Object.hasOwn(snapshot.files, file)) ||
      JSON.stringify(snapshot.databaseProviders) !== JSON.stringify(providers))
    throw new Error(id + ": snapshot and framework catalog disagree");
  validateFeaturePaths(entry, manifest.features, Object.keys(snapshot.files));
  const features = Object.keys(manifest.features);
  const resolved = resolveFeatures(features, manifest);
  if (resolved.autoAdded.length) throw new Error(id + ": missing feature dependency");
  const presets = Object.keys(FEATURE_PRESETS).filter(name =>
    FEATURE_PRESETS[name].every(feature => features.includes(feature)));
  const digest = createHash("sha256").update(await readFile(join(directory, "template-manifest.json"))).digest("hex");
  entries.push({ id, label, aliases, defaultPort, guides, providers, features, presets,
    requirements: snapshot.requirements, source: snapshot.source, manifestSha256: digest });
}

await writeFile(join(root, "dist/framework-manifest.json"),
  JSON.stringify({ schemaVersion: 1, defaultFramework, frameworks: entries }, null, 2) + "\n");
