import { defaultFramework } from "../src/frameworks.mjs";

function safePath(value) {
  return typeof value === "string" && value.split("/").every(part =>
    /^[a-zA-Z0-9_.-]+$/.test(part) && part !== "." && part !== "..");
}

export function validateCatalog(catalog) {
  const names = new Set();
  const sources = new Set();
  const positions = new Set();
  if (!Object.hasOwn(catalog, defaultFramework)) throw new Error("Missing default framework");
  for (const [id, entry] of Object.entries(catalog)) {
    if (entry.id !== id) throw new Error("Framework ID does not match catalog key: " + id);
    for (const name of [id, ...entry.aliases]) {
      if (typeof name !== "string" || !/^[a-z][a-z0-9-]*$/.test(name) || names.has(name))
        throw new Error("Invalid or duplicate framework name: " + name);
      names.add(name);
    }
    if (!Number.isSafeInteger(entry.order) || entry.order < 0 || positions.has(entry.order))
      throw new Error(id + ": invalid or duplicate order");
    positions.add(entry.order);
    if (!safePath(entry.source) || entry.source.includes("/") || sources.has(entry.source.toLowerCase()))
      throw new Error(id + ": invalid or duplicate source");
    sources.add(entry.source.toLowerCase());
    if (!entry.providers.length || new Set(entry.providers).size !== entry.providers.length ||
        entry.providers.some(db => !["postgresql", "mysql"].includes(db)))
      throw new Error(id + ": invalid providers");
    if (![...entry.guides, ...entry.paths].every(safePath) ||
        !["AGENTS.md", "CLAUDE.md", "docs/GUIDEBOOK.md"].every(file => entry.guides.includes(file)) ||
        !["template-features.json", entry.composeFile].every(file => entry.paths.includes(file)))
      throw new Error(id + ": invalid snapshot paths or missing guides");
  }
}

export function validateFeaturePaths(entry, features, paths) {
  const owners = new Map();
  for (const [feature, spec] of Object.entries(features)) {
    for (const [db, migrations] of Object.entries(spec.migrations ?? {})) {
      if (!entry.providers.includes(db)) throw new Error(entry.id + ": unsupported migration provider " + db);
      for (const path of migrations) {
        if (owners.has(path)) throw new Error(entry.id + ": duplicate migration owner for " + path);
        owners.set(path, feature);
      }
    }
    for (const pattern of [...spec.files, ...Object.values(spec.migrations ?? {}).flat()]) {
      const path = pattern.endsWith("/**") ? pattern.slice(0, -3) : pattern;
      if (!safePath(path) || !paths.some(file => file === path || file.startsWith(path + "/")))
        throw new Error(entry.id + "/" + feature + ": missing or unsafe feature path " + pattern);
    }
  }
}

export function ciMatrices(catalog, stage = "full") {
  validateCatalog(catalog);
  const rows = Object.values(catalog).sort((a, b) => a.order - b.order)
    .flatMap(({ id, providers }) => providers.map(database => ({ template: id, database })));
  const consumer = ["ubuntu-latest", "windows-latest"].flatMap(os =>
    rows.map(row => ({ os, ...row })));
  const compose = stage === "full" || stage === "macos-smoke" ? rows :
    rows.filter(({ template }) => (catalog[template].composeStage ?? template + "-compose") === stage);
  if (!compose.length) throw new Error("Unknown or empty Compose stage: " + stage);
  return { consumer: { include: consumer }, compose: { include: compose } };
}
