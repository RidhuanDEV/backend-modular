import { mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { validateProjectName } from "../arguments.js";
import { experimentalFrameworks } from "../frameworks.mjs";
import { command } from "../process.js";
import { readManifest } from "../templates.js";
import { verifySnapshot } from "./files.js";

export async function scaffoldRust(root: string, args: readonly string[]): Promise<void> {
  const { values, positionals, tokens } = parseArgs({
    args: [...args], allowPositionals: true, strict: true, tokens: true,
    options: {
      experimental: { type: "boolean" }, template: { type: "string", short: "t" },
      deployment: { type: "string" }, database: { type: "string" }, preset: { type: "string" },
      yes: { type: "boolean", short: "y" }, "no-install": { type: "boolean" },
    },
  });
  const names = tokens.filter(token => token.kind === "option").map(token => token.name);
  if (new Set(names).size !== names.length) throw new Error("Repeated experimental option");
  if (values.deployment !== undefined && values.deployment !== "modular-monolith")
    throw new Error("Rust only supports --deployment modular-monolith");
  const pilot = experimentalFrameworks.rust;
  if (!values.experimental || values.template !== pilot.id || (values.preset ?? "minimal") !== "minimal")
    throw new Error("Use --experimental --template rust --preset minimal");
  const name = positionals[0];
  if (!name || positionals.length !== 1) throw new Error("Provide one project folder name");
  validateProjectName(name);
  const database = values.database ?? "postgresql";
  if (database !== "postgresql" && database !== "mysql") throw new Error("Choose postgresql or mysql");
  const source = join(root, "templates", pilot.id);
  const manifest = await readManifest(source, pilot.id);
  if (!manifest.databaseProviders.includes(database) || !manifest.requirements.rust)
    throw new Error("Invalid Rust template capabilities");
  await verifySnapshot(source, manifest);
  const files = Object.keys(manifest.files);
  for (const path of files) {
    const input = join(source, path);
    if (await realpath(input) !== input) throw new Error("Linked Rust template file");
  }
  const target = resolve(await realpath(process.cwd()), name);
  await mkdir(target);
  for (const path of files) {
    if (path === "template-features.json") continue;
    const file = path === "gitignore.template" ? ".gitignore" :
      path === "gitattributes.template" ? ".gitattributes" : path;
    const output = join(target, file);
    await mkdir(dirname(output), { recursive: true });
    await writeFile(output, await readFile(join(source, path)), { flag: "wx" });
  }
  const metadata = { schemaVersion: 1, template: pilot.id, experimental: true,
    ...(values.deployment ? { deployment: values.deployment } : {}),
    databaseProvider: database, features: [], source: manifest.source };
  await writeFile(join(target, "backend-template.json"), JSON.stringify(metadata, null, 2) + "\n", { flag: "wx" });
  const start = `# ${name} · Rust pilot\n\nSet DB_PROVIDER=${database} and provide DATABASE_URL through the environment. ` +
    "Use a fresh disposable database. Run `cargo run --locked -- migrate` once, then `cargo run --locked`. " +
    "Check http://127.0.0.1:8080/ready. Stop with Ctrl+C.\n\n" +
    "See the [developer guide](docs/GUIDEBOOK.md) and [codebase map](AGENTS.md#codebase-map).\n";
  await writeFile(join(target, "GETTING-STARTED.md"), start, { flag: "wx" });
  if (!values["no-install"]) {
    const result = command("cargo", ["fetch", "--locked"], target, true);
    if (result.error || result.status !== 0) throw new Error("Project preserved. Retry cargo fetch --locked in the project.");
  }
  process.stdout.write(`Created ${name} (experimental Rust, ${database}). Read GETTING-STARTED.md.\n`);
}
