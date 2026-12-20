import { lstatSync, readdirSync, realpathSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { cliOptions, validateProjectName } from "./arguments.js";
import { objectRecord } from "./templates.js";
import { isFeatureId } from "./features.js";
import type { ProjectAnswers } from "./types.js";

const filename = "ridhuan.config.json";
const planning = {
  "dry-run": { type: "boolean" }, "save-config": { type: "boolean" },
  config: { type: "string" }, regenerate: { type: "string" },
} as const;

export interface Request {
  argv: string[];
  dryRun: boolean;
  save: boolean;
  regenerate: boolean;
}

async function configFlags(file: string): Promise<string[]> {
  const path = resolve(file);
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.size > 16384 || realpathSync(path) !== path)
    throw new Error("Expected an unlinked JSON configuration up to 16 KiB");
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(path, "utf8"));
  } catch {
    throw new Error("Invalid configuration JSON");
  }
  const data = objectRecord(raw, filename);
  if (data.schemaVersion !== 1 || typeof data.template !== "string")
    throw new Error("Configuration requires schemaVersion 1 and template");
  if (data.preset !== undefined && data.features !== undefined)
    throw new Error("Configuration cannot combine preset and features");
  const flags: string[] = [];
  for (const [key, value] of Object.entries(data)) {
    if (key === "schemaVersion") continue;
    if (key === "features" && Array.isArray(value) &&
        value.every(item => typeof item === "string" && isFeatureId(item)) && new Set(value).size === value.length) {
      flags.push("--features=" + (value.join(",") || "none"));
    } else if (key === "port" && Number.isInteger(value)) {
      flags.push("--port=" + String(value));
    } else if (key === "redis" && typeof value === "boolean") {
      flags.push(value ? "--redis" : "--no-redis");
    } else if (["template", "frontend", "database", "deployment", "mode", "storage", "preset", "java-package", "go-module"].includes(key)
        && typeof value === "string" && value.trim() && !/[\x00-\x1f]/.test(value)) {
      flags.push("--" + key + "=" + value);
    } else {
      throw new Error("Unknown configuration field or invalid value");
    }
  }
  return flags;
}

export async function request(args: string[]): Promise<Request> {
  if (!args.some(arg => arg.startsWith("--") && Object.hasOwn(planning, arg.slice(2).split("=")[0] ?? "")))
    return { argv: args, dryRun: false, save: false, regenerate: false };
  const { values, positionals, tokens } = parseArgs({
    args, allowPositionals: true, tokens: true, strict: true,
    options: { ...cliOptions, ...planning, experimental: { type: "boolean" } },
  });
  const names = tokens.filter(token => token.kind === "option").map(token => token.name);
  if (tokens.some(token => token.kind === "option-terminator")) throw new Error("Unexpected option terminator in project plan");
  if (names.length !== new Set(names).size) throw new Error("Repeated option in project plan");
  if (values.help || values.version || positionals.length !== 1 || !positionals[0])
    throw new Error("Provide one destination folder for the project plan");
  validateProjectName(positionals[0]);
  const regenerate = values.regenerate !== undefined;
  let file = values.config;
  if (values.regenerate !== undefined) {
    if (file !== undefined) throw new Error("Choose --config or --regenerate");
    validateProjectName(values.regenerate);
    const source = resolve(realpathSync(process.cwd()), values.regenerate);
    if (lstatSync(source).isSymbolicLink()) throw new Error("Linked source directory");
    file = join(source, filename);
  }
  const argv = [...positionals];
  for (const token of tokens) {
    if (token.kind !== "option" || Object.hasOwn(planning, token.name)) continue;
    if (file !== undefined && !["experimental", "yes", "no-install"].includes(token.name))
      throw new Error("Configuration conflicts with command-line project options");
    argv.push("--" + token.name + (token.value === undefined ? "" : "=" + token.value));
  }
  if (file !== undefined) argv.push(...await configFlags(file));
  if (regenerate && !values["no-install"]) argv.push("--no-install");
  if ((file !== undefined || values["dry-run"]) && !values.yes) argv.push("--yes");
  return { argv, dryRun: Boolean(values["dry-run"]), save: Boolean(values["save-config"]) || file !== undefined, regenerate };
}

export function portable(answers: ProjectAnswers) {
  return {
    schemaVersion: 1, template: answers.templateId, frontend: answers.frontend, database: answers.databaseProvider,
    features: answers.features, deployment: answers.deployment, mode: answers.mode,
    port: answers.appPort, redis: answers.enableRedis, storage: answers.uploadStorage,
    "go-module": answers.goModulePath,
    "java-package": answers.templateId === "springboot" ? answers.javaPackage : undefined,
  };
}

function conflict(path: string, requireNew: boolean): string | undefined {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat) return;
  if (stat.isSymbolicLink()) return "symlink or junction";
  if (!stat.isDirectory()) return "existing file";
  if (requireNew) return "destination already exists";
  if (readdirSync(path).length) return "non-empty directory";
  return undefined;
}

export function checkTarget(path: string, requireNew: boolean): void {
  const reason = conflict(path, requireNew);
  if (reason) throw new Error("Project target conflict: " + reason + " at " + path);
}

export function preview(target: string, requireNew: boolean, options: object, save: boolean, version: string, install: boolean): void {
  const problem = conflict(target, requireNew);
  process.stdout.write(JSON.stringify({ dryRun: true, version, target, options, install,
    config: save ? join(target, filename) : null, conflicts: problem ? [problem] : [] }, null, 2) + "\n");
  if (problem) throw new Error("Project target conflict: " + problem);
}

export async function saveConfig(target: string, options: object): Promise<void> {
  await writeFile(join(target, filename), JSON.stringify(options, null, 2) + "\n", { flag: "wx" });
}
