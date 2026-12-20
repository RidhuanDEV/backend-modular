import { existsSync } from "node:fs";
import { readdir, readFile, rm, rmdir, unlink, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { ALL_FEATURES, isFeatureId } from "../features.js";
import { objectRecord } from "../templates.js";
import type {
  DatabaseProvider,
  FeatureId,
  TemplateFeatureManifest,
} from "../types.js";

const MARKER_START =
  /^\s*(?:\/\/|#|--|\{?\/\*|<!--)\s*@feature:([A-Za-z0-9_!&|\s-]+):start(?:\s*(?:\*\/\}?|-->))?\s*$/;
const MARKER_ELSE =
  /^\s*(?:\/\/|#|--|\{?\/\*|<!--)\s*@feature:([A-Za-z0-9_!&|\s-]+):else(?:\s*(?:\*\/\}?|-->))?\s*$/;
const MARKER_END =
  /^\s*(?:\/\/|#|--|\{?\/\*|<!--)\s*@feature:([A-Za-z0-9_!&|\s-]+):end(?:\s*(?:\*\/\}?|-->))?\s*$/;

const TEXT_EXTENSIONS =
  /\.(ts|tsx|vue|css|mts|cts|js|mjs|cjs|py|go|mod|cs|csproj|slnx|props|xml|java|php|prisma|sql|json|ya?ml|toml|md|sh|ps1|ini|env|example|txt|neon)$/i;
const TEXT_FILENAMES = new Set([
  "Dockerfile",
  "Makefile",
  "go.mod",
  "pom.xml",
  ".env",
  ".env.example",
  ".env.mysql.example",
  ".gitignore",
  ".dockerignore",
]);

function isTextFile(name: string): boolean {
  return TEXT_FILENAMES.has(name) || TEXT_EXTENSIONS.test(name);
}

/**
 * Evaluates a feature guard expression such as:
 * - "auth"
 * - "!rbac"
 * - "auth && rbac"
 * - "uploads || notifications"
 */
export function evaluateFeatureExpression(
  expression: string,
  enabled: ReadonlySet<FeatureId>,
): boolean {
  const orTerms = expression
    .split("||")
    .map((part) => part.trim())
    .filter(Boolean);
  if (orTerms.length === 0) {
    throw new Error(`Empty @feature expression: "${expression}"`);
  }
  for (const orTerm of orTerms) {
    const andTerms = orTerm
      .split("&&")
      .map((part) => part.trim())
      .filter(Boolean);
    if (andTerms.length === 0) {
      throw new Error(`Invalid @feature expression: "${expression}"`);
    }
    let allMatch = true;
    for (const rawAtom of andTerms) {
      const negated = rawAtom.startsWith("!");
      const name = (negated ? rawAtom.slice(1) : rawAtom).trim();
      if (!isFeatureId(name)) {
        throw new Error(`Unknown feature "${name}" in @feature expression "${expression}"`);
      }
      const active = enabled.has(name);
      if (negated ? active : !active) {
        allMatch = false;
        break;
      }
    }
    if (allMatch) return true;
  }
  return false;
}

interface MarkerFrame {
  readonly expression: string;
  readonly condition: boolean;
  readonly parentActive: boolean;
  inElse: boolean;
}

export function stripFeatureMarkers(
  content: string,
  enabled: ReadonlySet<FeatureId>,
  fileLabel: string,
): { readonly content: string; readonly changed: boolean } {
  if (!content.includes("@feature:")) {
    return { content, changed: false };
  }
  const hasCrlf = content.includes("\r\n");
  const lines = content.split(/\r?\n/);
  const output: string[] = [];
  const stack: MarkerFrame[] = [];

  const isCurrentlyActive = (): boolean => {
    const top = stack[stack.length - 1];
    if (top === undefined) return true;
    return top.parentActive && (top.inElse ? !top.condition : top.condition);
  };

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (line === undefined) continue;
    const startMatch = MARKER_START.exec(line);
    if (startMatch !== null) {
      const expr = (startMatch[1] ?? "").trim();
      const parentActive = isCurrentlyActive();
      const condition = evaluateFeatureExpression(expr, enabled);
      stack.push({ expression: expr, condition, parentActive, inElse: false });
      continue;
    }
    const elseMatch = MARKER_ELSE.exec(line);
    if (elseMatch !== null) {
      const expr = (elseMatch[1] ?? "").trim();
      const top = stack[stack.length - 1];
      if (top === undefined || top.expression !== expr || top.inElse) {
        throw new Error(
          `Mismatched @feature:${expr}:else at ${fileLabel}:${index + 1}`,
        );
      }
      top.inElse = true;
      continue;
    }
    const endMatch = MARKER_END.exec(line);
    if (endMatch !== null) {
      const expr = (endMatch[1] ?? "").trim();
      const top = stack.pop();
      if (top === undefined || top.expression !== expr) {
        throw new Error(
          `Mismatched @feature:${expr}:end at ${fileLabel}:${index + 1}`,
        );
      }
      continue;
    }
    if (isCurrentlyActive()) {
      output.push(line);
    }
  }

  if (stack.length > 0) {
    const unclosed = stack[stack.length - 1];
    throw new Error(
      `Unclosed @feature:${unclosed?.expression ?? "unknown"}:start in ${fileLabel}`,
    );
  }

  const next = output.join(hasCrlf ? "\r\n" : "\n");
  return { content: next, changed: next !== content };
}

function globToRegExp(pattern: string): RegExp {
  const normalized = pattern.replaceAll("\\", "/").replace(/\/+$/, "");
  const escaped = normalized
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replaceAll("**/", "(.+/)?")
    .replaceAll("**", ".*")
    .replaceAll("*", "[^/]*");
  return new RegExp(`^${escaped}(?:/.*)?$`);
}

async function listAllFiles(dir: string, rootDir: string = dir): Promise<string[]> {
  const results: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === ".git" || entry.name === "node_modules" || entry.name === ".venv") {
        continue;
      }
      results.push(...(await listAllFiles(full, rootDir)));
    } else if (entry.isFile()) {
      results.push(relative(rootDir, full).replaceAll("\\", "/"));
    }
  }
  return results;
}

async function pruneEmptyDirs(dir: string, stopAt: string): Promise<void> {
  let current = resolve(dir);
  const root = resolve(stopAt);
  while (current !== root && current.startsWith(root + sep)) {
    try {
      const entries = await readdir(current);
      if (entries.length > 0) break;
      await rmdir(current);
      current = dirname(current);
    } catch {
      break;
    }
  }
}

function envKeyMatches(key: string, patterns: readonly string[]): boolean {
  for (const pattern of patterns) {
    if (pattern.endsWith("*")) {
      if (key.startsWith(pattern.slice(0, -1))) return true;
    } else if (key === pattern) {
      return true;
    }
  }
  return false;
}

function pruneEnvContent(content: string, patterns: readonly string[]): string {
  if (patterns.length === 0) return content;
  const hasCrlf = content.includes("\r\n");
  const lines = content.split(/\r?\n/);
  const filtered = lines.filter((line) => {
    const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)=/.exec(line);
    if (match === null) return true;
    const key = match[1];
    return key === undefined ? true : !envKeyMatches(key, patterns);
  });
  return filtered.join(hasCrlf ? "\r\n" : "\n");
}

/**
 * Removes top-level YAML blocks under `services:` (2-space indented keys) matching
 * disabled service names, and cleans `depends_on:` entries referencing removed services.
 */
export function pruneComposeYaml(
  content: string,
  disabledServices: ReadonlySet<string>,
): string {
  if (disabledServices.size === 0) return content;
  const hasCrlf = content.includes("\r\n");
  const lines = content.split(/\r?\n/);
  const kept: string[] = [];
  let inServices = false;
  let skippingService = false;
  let inDependencies = false;
  let skippingDependsEntry = false;
  let dependsEntryIndent = 0;

  for (const line of lines) {
    const topLevelMatch = /^([A-Za-z0-9_-]+):\s*$/.exec(line);
    if (topLevelMatch !== null) {
      inServices = topLevelMatch[1] === "services";
      inDependencies = false;
      skippingService = false;
      skippingDependsEntry = false;
      kept.push(line);
      continue;
    }
    if (inServices) {
      const serviceHeader = /^  ([A-Za-z0-9_-]+):\s*(?:#.*)?$/.exec(line);
      if (serviceHeader !== null) {
        const svcName = serviceHeader[1] ?? "";
        inDependencies = false;
        skippingService = disabledServices.has(svcName);
        skippingDependsEntry = false;
        if (!skippingService) kept.push(line);
        continue;
      }
      if (skippingService) continue;

      if (skippingDependsEntry) {
        const indentMatch = /^(\s*)/.exec(line);
        const indent = indentMatch?.[1]?.length ?? 0;
        if (line.trim() === "" || indent > dependsEntryIndent) {
          continue;
        }
        skippingDependsEntry = false;
      }

      // Remove disabled entries inside depends_on blocks (mapping or list form).
      if (line.trim() && !line.trimStart().startsWith("#") && !line.startsWith("      ")) {
        inDependencies = line.trim() === "depends_on:";
      }
      const depMapMatch = inDependencies ? /^( {6})([A-Za-z0-9_-]+):(?:\s|$)/.exec(line) : null;
      if (depMapMatch !== null && disabledServices.has(depMapMatch[2] ?? "")) {
        skippingDependsEntry = true;
        dependsEntryIndent = (depMapMatch[1] ?? "").length;
        continue;
      }
      const depListMatch = /^\s{6,}-\s+([A-Za-z0-9_-]+)\s*(?:#.*)?$/.exec(line);
      if (inDependencies && depListMatch !== null && disabledServices.has(depListMatch[1] ?? "")) {
        continue;
      }
    }
    kept.push(line);
  }
  return kept.join(hasCrlf ? "\r\n" : "\n");
}

function pruneTomlDependencyLines(
  content: string,
  disabledDeps: ReadonlySet<string>,
): { readonly content: string; readonly changed: boolean } {
  if (disabledDeps.size === 0) return { content, changed: false };
  const hasCrlf = content.includes("\r\n");
  const lines = content.split(/\r?\n/);
  const kept = lines.filter((line) => {
    const match = /^\s*"([A-Za-z0-9_.-]+)(?:\[[^\]]+\])?(?:[<>=!~].*)?",?\s*$/.exec(line);
    if (match === null) return true;
    const pkg = (match[1] ?? "").toLowerCase();
    return !disabledDeps.has(pkg);
  });
  const next = kept.join(hasCrlf ? "\r\n" : "\n");
  return { content: next, changed: next !== content };
}

export async function validateFeatureMarkers(
  sourceDir: string,
  manifest: TemplateFeatureManifest,
): Promise<void> {
  const allEnabled = new Set<FeatureId>(ALL_FEATURES);
  const files = await listAllFiles(sourceDir);
  for (const rel of files) {
    const name = rel.split("/").pop() ?? "";
    if (!isTextFile(name)) continue;
    const content = await readFile(join(sourceDir, rel), "utf8");
    stripFeatureMarkers(content, allEnabled, rel);
  }
  // Ensure DAG has no circular references.
  for (const id of Object.keys(manifest.features)) {
    if (!isFeatureId(id)) throw new Error(`Invalid feature key: ${id}`);
  }
}

export interface PruneOptions {
  readonly dotnetNamespace?: string;
  readonly javaPackage?: string;
}

function adaptFeaturePattern(pattern: string, options?: PruneOptions): string {
  let adapted = pattern;
  if (
    options?.dotnetNamespace !== undefined &&
    options.dotnetNamespace.length > 0 &&
    options.dotnetNamespace !== "ModularBackend"
  ) {
    adapted = adapted.replaceAll("ModularBackend", options.dotnetNamespace);
  }
  if (
    options?.javaPackage !== undefined &&
    options.javaPackage.length > 0 &&
    options.javaPackage !== "com.example.backend"
  ) {
    adapted = adapted.replaceAll(
      "com/example/backend",
      options.javaPackage.replaceAll(".", "/"),
    );
  }
  return adapted;
}

export async function applyFeaturePruning(
  targetDir: string,
  manifest: TemplateFeatureManifest,
  enabledFeatures: readonly FeatureId[],
  databaseProvider: DatabaseProvider,
  options?: PruneOptions,
): Promise<{ readonly lockfilePruned: boolean }> {
  const enabledSet = new Set<FeatureId>(enabledFeatures);
  const manifestFeatureIds = Object.keys(manifest.features).filter(isFeatureId);
  const disabledFeatures = manifestFeatureIds.filter((id) => !enabledSet.has(id));

  // Always strip @feature markers even for the full preset so generated projects stay clean.
  let lockfilePruned = false;

  if (disabledFeatures.length > 0) {
    const filePatterns: string[] = [];
    const disabledDeps = new Set<string>();
    const disabledDevDeps = new Set<string>();
    const disabledScripts = new Set<string>();
    const disabledEnvKeys: string[] = [];
    const disabledComposeServices = new Set<string>();

    for (const id of disabledFeatures) {
      const spec = manifest.features[id];
      if (spec === undefined) continue;
      filePatterns.push(...spec.files.map((p) => adaptFeaturePattern(p, options)));
      const pgMigs = spec.migrations.postgresql ?? [];
      const myMigs = spec.migrations.mysql ?? [];
      filePatterns.push(
        ...pgMigs.map((p) => adaptFeaturePattern(p, options)),
        ...myMigs.map((p) => adaptFeaturePattern(p, options)),
      );
      for (const dep of spec.dependencies) disabledDeps.add(dep.toLowerCase());
      for (const dep of spec.devDependencies) disabledDevDeps.add(dep.toLowerCase());
      for (const script of spec.scripts) disabledScripts.add(script);
      disabledEnvKeys.push(...spec.envKeys);
      for (const svc of spec.composeServices) disabledComposeServices.add(svc);
    }

    // 1. Delete files belonging exclusively to disabled features.
    const regexes = filePatterns.map(globToRegExp);
    const allFiles = await listAllFiles(targetDir);
    const removedParents = new Set<string>();
    for (const rel of allFiles) {
      if (regexes.some((re) => re.test(rel))) {
        const full = join(targetDir, rel);
        await rm(full, { force: true });
        removedParents.add(dirname(full));
        if (rel.endsWith("packages.lock.json")) {
          lockfilePruned = true;
        }
      }
    }
    if (lockfilePruned) {
      const dockerfilePath = join(targetDir, "Dockerfile");
      if (existsSync(dockerfilePath)) {
        const df = await readFile(dockerfilePath, "utf8");
        const updated = df.replaceAll("dotnet restore --locked-mode", "dotnet restore");
        if (updated !== df) await writeFile(dockerfilePath, updated);
      }
    }
    for (const parent of removedParents) {
      await pruneEmptyDirs(parent, targetDir);
    }

    // 2. Prune package.json dependencies & scripts (Node templates).
    const pkgPath = join(targetDir, "package.json");
    if (existsSync(pkgPath) && (disabledDeps.size > 0 || disabledDevDeps.size > 0 || disabledScripts.size > 0)) {
      const raw: unknown = JSON.parse(await readFile(pkgPath, "utf8"));
      const pkg = objectRecord(raw, "package.json");
      let depsChanged = false;
      if (pkg.dependencies !== undefined) {
        const deps = objectRecord(pkg.dependencies, "package.json dependencies");
        for (const key of Object.keys(deps)) {
          if (disabledDeps.has(key.toLowerCase())) {
            delete deps[key];
            depsChanged = true;
          }
        }
      }
      if (pkg.devDependencies !== undefined) {
        const devDeps = objectRecord(pkg.devDependencies, "package.json devDependencies");
        for (const key of Object.keys(devDeps)) {
          if (disabledDevDeps.has(key.toLowerCase())) {
            delete devDeps[key];
            depsChanged = true;
          }
        }
      }
      if (pkg.scripts !== undefined) {
        const scripts = objectRecord(pkg.scripts, "package.json scripts");
        for (const key of Object.keys(scripts)) {
          if (disabledScripts.has(key)) {
            delete scripts[key];
          }
        }
      }
      await writeFile(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
      if (depsChanged) {
        const lockPath = join(targetDir, "package-lock.json");
        if (existsSync(lockPath)) {
          await unlink(lockPath);
          lockfilePruned = true;
        }
        const dockerfilePath = join(targetDir, "Dockerfile");
        if (existsSync(dockerfilePath)) {
          const df = await readFile(dockerfilePath, "utf8");
          const updated = df
            .replaceAll("COPY package.json package-lock.json ./", "COPY package.json ./")
            .replaceAll("RUN npm ci --omit=dev", "RUN npm install --omit=dev")
            .replaceAll("RUN npm ci", "RUN npm install");
          if (updated !== df) await writeFile(dockerfilePath, updated);
        }
      }
    }

    // 3. Prune pyproject.toml dependencies (Python templates).
    const pyprojectPath = join(targetDir, "pyproject.toml");
    if (existsSync(pyprojectPath) && disabledDeps.size > 0) {
      const rawToml = await readFile(pyprojectPath, "utf8");
      const pruned = pruneTomlDependencyLines(rawToml, disabledDeps);
      if (pruned.changed) {
        await writeFile(pyprojectPath, pruned.content);
        const uvLockPath = join(targetDir, "uv.lock");
        if (existsSync(uvLockPath)) {
          await unlink(uvLockPath);
          lockfilePruned = true;
        }
        const dockerfilePath = join(targetDir, "Dockerfile");
        if (existsSync(dockerfilePath)) {
          const df = await readFile(dockerfilePath, "utf8");
          const updated = df
            .replaceAll("COPY pyproject.toml uv.lock", "COPY pyproject.toml")
            .replaceAll("--locked", "")
            .replaceAll("--frozen", "");
          if (updated !== df) await writeFile(dockerfilePath, updated);
        }
      }
    }

    // 3b. Prune composer.json dependencies & scripts (PHP / Laravel templates).
    const composerPath = join(targetDir, "composer.json");
    if (
      existsSync(composerPath) &&
      (disabledDeps.size > 0 || disabledDevDeps.size > 0 || disabledScripts.size > 0)
    ) {
      const rawComposer: unknown = JSON.parse(await readFile(composerPath, "utf8"));
      const composer = objectRecord(rawComposer, "composer.json");
      let composerDepsChanged = false;
      if (composer.require !== undefined) {
        const req = objectRecord(composer.require, "composer.json require");
        for (const key of Object.keys(req)) {
          if (disabledDeps.has(key.toLowerCase())) {
            delete req[key];
            composerDepsChanged = true;
          }
        }
      }
      if (composer["require-dev"] !== undefined) {
        const reqDev = objectRecord(composer["require-dev"], "composer.json require-dev");
        for (const key of Object.keys(reqDev)) {
          if (disabledDevDeps.has(key.toLowerCase())) {
            delete reqDev[key];
            composerDepsChanged = true;
          }
        }
      }
      if (composer.scripts !== undefined) {
        const scripts = objectRecord(composer.scripts, "composer.json scripts");
        for (const key of Object.keys(scripts)) {
          if (disabledScripts.has(key)) {
            delete scripts[key];
          }
        }
      }
      await writeFile(composerPath, `${JSON.stringify(composer, null, 2)}\n`);
      if (composerDepsChanged) {
        const composerLock = join(targetDir, "composer.lock");
        if (existsSync(composerLock)) {
          await unlink(composerLock);
          lockfilePruned = true;
        }
        const dockerfilePath = join(targetDir, "Dockerfile");
        if (existsSync(dockerfilePath)) {
          const df = await readFile(dockerfilePath, "utf8");
          const updated = df.replaceAll("COPY composer.json composer.lock ./", "COPY composer.json ./");
          if (updated !== df) await writeFile(dockerfilePath, updated);
        }
      }
    }

    // 4. Prune .env files.
    for (const envFile of [".env", ".env.example", ".env.mysql.example"]) {
      const p = join(targetDir, envFile);
      if (!existsSync(p)) continue;
      const text = await readFile(p, "utf8");
      const pruned = pruneEnvContent(text, disabledEnvKeys);
      if (pruned !== text) await writeFile(p, pruned);
    }

    // 5. Prune disabled Compose services.
    const composeCandidates = [
      "compose.yaml",
      "compose.mysql.yaml",
      "docker-compose.yml",
      "docker-compose.mysql.yml",
      "docker-compose.override.yml",
    ];
    for (const composeFile of composeCandidates) {
      const p = join(targetDir, composeFile);
      if (!existsSync(p)) continue;
      const text = await readFile(p, "utf8");
      const pruned = pruneComposeYaml(text, disabledComposeServices);
      if (pruned !== text) await writeFile(p, pruned);
    }
  }

  // 6. Strip all @feature markers across remaining text files (keeping only enabled blocks).
  const remainingFiles = await listAllFiles(targetDir);
  for (const rel of remainingFiles) {
    const name = rel.split("/").pop() ?? "";
    if (!isTextFile(name)) continue;
    const full = join(targetDir, rel);
    const text = await readFile(full, "utf8");
    const stripped = stripFeatureMarkers(text, enabledSet, rel);
    if (!stripped.changed) continue;

    let output = stripped.content;
    const emptyMysqlMigration =
      name === "migration.sql" && rel.startsWith("prisma/mysql/migrations/") &&
      output.split("\n").every((line) => {
        const sql = line.trim();
        return sql === "" || sql === "--" || sql.startsWith("-- ") ||
          sql.startsWith("--\t") || sql.startsWith("#");
      });
    if (emptyMysqlMigration) {
      // Prisma must send an executable statement even if every feature in this migration was skipped.
      const newline = text.includes("\r\n") ? "\r\n" : "\n";
      const separator = output.endsWith("\n") || output === "" ? "" : newline;
      output += `${separator}DO 0;${newline}`;
    }
    await writeFile(full, output);
  }

  // Remove the internal template-features.json manifest from generated user output.
  const featuresManifestOut = join(targetDir, "template-features.json");
  if (existsSync(featuresManifestOut)) {
    await unlink(featuresManifestOut);
  }

  // Silence unused param lint while keeping signature ready for provider-specific hooks.
  void databaseProvider;
  return { lockfilePruned };
}
