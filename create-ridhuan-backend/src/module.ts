import { lstat, readFile, readdir, realpath, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { ALL_FEATURES, isFeatureId } from "./features.js";
import { experimentalFrameworks, frameworkList } from "./frameworks.mjs";
import { command } from "./process.js";
import { objectRecord } from "./templates.js";
import type { TemplateId } from "./types.js";

type Backend = TemplateId | keyof typeof experimentalFrameworks;
interface Recipe {
  commands: string[];
  source: string;
  review: string;
}

function recipe(id: Backend, name: string): Recipe {
  const slug = name.replace(/([A-Z]+)([A-Z][a-z])/g, "$1-$2").replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
  const snake = slug.replaceAll("-", "_");
  const plural = /[^aeiou]y$/.test(slug) ? slug.slice(0, -1) + "ies" :
    slug + (/(s|x|z|ch|sh)$/.test(slug) ? "es" : "s");
  switch (id) {
    case "express-typescript":
      return { commands: ["npm run make:crud -- " + slug], source: "src/modules/" + slug,
        review: "Review the endpoint registry, permission constants, app mounts and Postman requests together." };
    case "nestjs":
      return { commands: ["npm run build", "npm run generate:feature -- " + plural], source: "src/modules/" + plural,
        review: "Confirm the plural folder name, module registration and policy before adding handlers." };
    case "laravel":
      return { commands: ["php artisan make:backend-module " + name], source: "app/Modules/" + name,
        review: "Review the policy, resource and EndpointRegistry. Run php artisan backend:verify-contract." };
    case "fastapi":
      return { commands: ["uv run --locked backend generate-module " + snake], source: "src/app/modules/" + snake,
        review: "Review the router mount, model registration, schemas and both Alembic histories." };
    case "springboot":
      return { commands: ["./mvnw -B -DskipTests package", "java -jar target/app.jar --app.mode=generate-module --module.name=" + name],
        source: "src/main/java", review: "Check the " + name.toLowerCase() + " package, both endpoint inventories and Flyway drafts." };
    case "golang":
      return { commands: [], source: "internal/db",
        review: "Add " + snake + ".sql under queries and mysql/queries. Run make sqlc and update the MySQL adapter." };
    case "dotnet":
      return { commands: [], source: "src",
        review: "Define " + name + "Entry in Domain, a response contract in Application and an owner-filtered IBackendStore method." };
    case "rust":
      return { commands: [], source: "src",
          review: "Add a private " + snake + " module. Bind SQLx query parameters. Check both providers with scripts/smoke.py and test access rules in scripts/modules.py." };
  }
}

async function checked(path: string, directory = false): Promise<string> {
  const absolute = resolve(path);
  const info = await lstat(absolute);
  if ((directory ? !info.isDirectory() : !info.isFile()) || await realpath(absolute) !== absolute)
    throw new Error("Expected an unlinked project path: " + path);
  return absolute;
}

async function project() {
  const file = await checked("backend-template.json");
  if ((await lstat(file)).size > 65536) throw new Error("Project metadata too large");
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(file, "utf8"));
  } catch {
    throw new Error("Invalid backend-template.json");
  }
  const { schemaVersion, template, databaseProvider, features } = objectRecord(raw, "project metadata");
  const backend = [...frameworkList, ...Object.values(experimentalFrameworks)].find(item => item.id === template);
  if (schemaVersion !== 1 || !backend || (databaseProvider !== "mysql" && databaseProvider !== "postgresql") ||
      !Array.isArray(features) || !features.every((item: unknown) => typeof item === "string" && isFeatureId(item)) ||
      new Set(features).size !== features.length) throw new Error("Unsupported project metadata");
  return { template: backend.id, databaseProvider, features: ALL_FEATURES.filter(id => features.includes(id)) };
}

const javaReserved = new Set("class record enum interface user role permission notification auth upload system".split(" "));
const phpReserved = new Set((
  "auth users roles permissions uploads notifications system abstract and array as break callable case catch " +
  "class clone const continue declare default die do echo else elseif empty enddeclare endfor endforeach endif " +
  "endswitch endwhile enum eval exit extends final finally fn for foreach function global goto if implements " +
  "include instanceof insteadof interface isset list match namespace new or parent print private protected " +
  "public readonly require return self static switch throw trait try unset use var while xor yield " +
  "bool false float int iterable mixed never null object string true void"
).split(" "));

async function checkSpring(name: string): Promise<void> {
  for (const path of ["contracts/endpoints.json", "src/main/resources/contracts/endpoints.json"]) {
    const file = await checked(path);
    if ((await lstat(file)).size > 4 * 1024 * 1024) throw new Error("Endpoint inventory too large");
    let raw: unknown;
    try {
      raw = JSON.parse(await readFile(file, "utf8"));
    } catch {
      throw new Error("Invalid endpoint inventory");
    }
    const { operations } = objectRecord(raw, "endpoint inventory");
    if (!Array.isArray(operations)) throw new Error("Invalid endpoint operations");
    for (const item of operations) {
      const { module } = objectRecord(item, "endpoint");
      if (typeof module !== "string") throw new Error("Invalid endpoint module");
      if (module.toLowerCase() === name.toLowerCase()) throw new Error("Module already registered");
    }
  }
}

export async function addModule(args: string[]): Promise<void> {
  const [name, ...flags] = args;
  const native = flags.includes("--native");
  if (!name || new Set(flags).size !== flags.length || flags.some(flag => flag !== "--dry-run" && flag !== "--native") ||
      !/^[A-Z][A-Za-z0-9]{1,47}$/.test(name) || /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i.test(name))
    throw new Error("Usage: module add PaymentHistory [--dry-run] [--native] (PascalCase, 2-48 ASCII characters)");
  const meta = await project();
  const guide = "docs/GUIDEBOOK.md";
  const docs = await checked("docs", true);
  await checked(guide);
  const filename = "module-" + name + ".md";
  const output = "docs/" + filename;
  const { source, review, commands } = recipe(meta.template, name);
  if ((meta.template === "springboot" && javaReserved.has(name.toLowerCase())) ||
      (meta.template === "laravel" && phpReserved.has(name.toLowerCase())))
    throw new Error("Reserved module name");
  if (meta.template === "fastapi" && source.slice("src/app/modules/".length).length > 40)
    throw new Error("FastAPI module names cannot exceed 40 characters in snake_case");
  const full = ALL_FEATURES.every(feature => meta.features.includes(feature));
  const steps = full ? commands : [];
  if (native && !steps.length) throw new Error("Native generation requires a supported full project. Omit --native for guidance.");
  if (meta.template === "springboot" && full) await checkSpring(name);
  const conflicts: string[] = [];
  if (!native && (await readdir(docs)).some(entry => entry.toLowerCase() === filename.toLowerCase())) conflicts.push(output);
  if (steps.length && meta.template !== "springboot") {
    const parent = source.slice(0, source.lastIndexOf("/"));
    const entries = await readdir(await checked(parent, true));
    if (entries.some(entry => (parent + "/" + entry).toLowerCase() === source.toLowerCase())) conflicts.push(source);
  }
  if (conflicts.length) throw new Error("Module conflict: " + conflicts.join(", "));
  const safety = full ? "Review the draft offline in an isolated checkout before enabling routes." :
    "Keep private routes disabled. Use a separate full project for the protected walkthrough.";
  const plan = { ...meta, name, native, output: native ? null : output, guide, source, review, commands: steps, safety, conflicts };
  if (flags.includes("--dry-run")) {
    process.stdout.write(JSON.stringify(plan, null, 2) + "\n");
    return;
  }
  if (native) {
    for (const step of steps) {
      const [program, ...parameters] = step.split(" ");
      if (!program) throw new Error("Missing native command");
      const result = command(program === "./mvnw" ? "mvnw" : program, parameters, process.cwd(), true);
      if (result.error || result.status !== 0)
        throw new Error("Native step failed: " + step + ". Inspect local changes before retrying.");
    }
    process.stdout.write("Review generated changes before starting the service. " + review + "\n");
    return;
  }
  const text = [
    "# " + name, "", meta.template + " / " + meta.databaseProvider + " / " + (meta.features.join(", ") || "minimal"),
    "", "[Guidebook](GUIDEBOOK.md) · [Code map](../AGENTS.md)", "", safety, "",
    "## Implementation", "", "Start in `" + source + "`. " + review, "",
    ...(steps.length ? ["Review these native commands before running them from the project root.", "", "```sh", ...steps, "```", ""] : []),
    "## Acceptance checks", "",
    "- [ ] Derive ownership from the authenticated actor and check permissions before querying.",
    "- [ ] Test unauthenticated, forbidden, cross-owner and authorized reads.",
    "- [ ] Review explicit response fields, bounded pagination and the OpenAPI contract.",
    "- [ ] Rehearse new migrations separately on disposable PostgreSQL and MySQL databases.", "",
  ].join("\n");
  await writeFile(output, text, { flag: "wx" });
  process.stdout.write("Created " + output + ". No generator or migration was executed.\n");
}
