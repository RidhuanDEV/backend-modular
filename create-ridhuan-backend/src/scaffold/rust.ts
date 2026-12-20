import { randomBytes } from "node:crypto";
import { mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { parseCliArgs, validateProjectName } from "../arguments.js";
import { dedicatedFrameworks } from "../frameworks.mjs";
import type { DatabaseProvider, FeatureId } from "../types.js";
import { checkTarget, preview, saveConfig, type Request } from "../planning.js";
import { command } from "../process.js";
import { FEATURE_PRESETS, isFeaturePreset, parseFeaturesFlag, readFeatureManifest, resolveFeatures } from "../features.js";
import { validateDeployment, writeObserver } from "../deployment.js";
import { stripFeatureMarkers } from "./prune.js";
import { objectRecord, readManifest } from "../templates.js";
import { cargoProfile, compose, variants } from "./rust-profile.js";
import { verifySnapshot } from "./files.js";
import { frontendSteps, installFrontend, scaffoldFrontend } from "./frontend.js";

export async function scaffoldRust(root: string, plan: Request, version: string): Promise<void> {
  const { values, positionals, tokens } = parseArgs({
    args: plan.argv, allowPositionals: true, strict: true, tokens: true,
    options: {
      experimental: { type: "boolean" }, template: { type: "string", short: "t" },
      mode: { type: "string" }, storage: { type: "string" }, features: { type: "string" }, deployment: { type: "string" }, frontend: { type: "string" }, database: { type: "string" }, preset: { type: "string" },
      yes: { type: "boolean", short: "y" }, "no-install": { type: "boolean" },
    },
  });
  const names = tokens.filter(token => token.kind === "option").map(token => token.name);
  if (new Set(names).size !== names.length) throw new Error("Repeated Rust option");
  const descriptor = dedicatedFrameworks.rust;
  if (values.template !== descriptor.id) throw new Error("Use --template rust");
  const { deployment } = values;
  const { frontend } = parseCliArgs(["--frontend", values.frontend ?? "none"]);
  if (deployment !== undefined && deployment !== "modular-monolith" && deployment !== "api-worker" && deployment !== "microservice")
    throw new Error("Unknown deployment");
  if (values.features !== undefined && values.preset !== undefined) throw new Error("Choose either --features or --preset");
  const preset = values.preset ?? "minimal";
  if (!isFeaturePreset(preset)) throw new Error("Unknown Rust preset");
  const name = positionals[0];
  if (!name || positionals.length !== 1) throw new Error("Provide one project folder name");
  validateProjectName(name);
  const database = values.database === "pg" || values.database === "postgres" ? "postgresql" : values.database ?? "postgresql";
  if (database !== "postgresql" && database !== "mysql") throw new Error("Choose postgresql or mysql");
  const source = join(root, "templates", descriptor.id);
  const manifest = await readManifest(source, descriptor.id);
  if (!manifest.databaseProviders.includes(database) || !manifest.requirements.rust)
    throw new Error("Invalid Rust template capabilities");
  await verifySnapshot(source, manifest);
  const spec = await readFeatureManifest(source);
  if (!spec) throw new Error("Missing Rust feature manifest");
  const chosen = values.features === undefined ? FEATURE_PRESETS[preset] : parseFeaturesFlag(values.features);
  const requested: readonly FeatureId[] = frontend ? [...chosen, "rbac"] : chosen;
  const { features } = resolveFeatures(requested, spec);
  if (features.some(id => !spec.features[id])) throw new Error("Unsupported Rust feature");
  validateDeployment(deployment, features);
  const mode = values.mode ?? "manual";
  if (mode !== "manual" && mode !== "docker") throw new Error("Choose manual or docker mode");
  const storage = values.storage ?? "local";
  if (storage !== "local" && storage !== "s3") throw new Error("Expected local or s3 storage");
  if (values.storage !== undefined && !features.includes("uploads")) throw new Error("--storage requires uploads");
  const selection = values.features === undefined ? { preset } : { features };
  const cargo = await cargoProfile(source, features, storage);
  const enabled = new Set(features);
  const excluded = new Set<string>();
  for (const [id, feature] of Object.entries(spec.features)) {
    if (!features.some(item => item === id)) for (const file of feature.files) excluded.add(file);
  }
  const selectedVariants: string[] = [database];
  if (enabled.has("uploads")) selectedVariants.push(storage);
  if (deployment === "api-worker") selectedVariants.push("split");
  const files = Object.keys(manifest.files);
  const project = resolve(await realpath(process.cwd()), name);
  const target = frontend ? join(project, "backend") : project;
  const options = { schemaVersion: 1, template: descriptor.id, frontend, ...selection, mode: values.mode, storage: values.storage, database, deployment };
  const install = mode === "manual" && !values["no-install"];
  if (plan.dryRun) return preview(project, true, options, plan.save, version, install);
  checkTarget(project, true);
  await mkdir(target, { recursive: true });
  if (frontend && !chosen.includes("rbac")) process.stdout.write("Added auth and rbac, which the frontend needs\n");
  for (const path of files) {
    if (path === "init-postgres.sql" && database !== "postgresql") continue;
    if (excluded.has(path) || path === "template-features.json" || path === "cargo-profiles.json") continue;
    if (path.endsWith("/0003_upload_recovery.sql") && !enabled.has("uploads")) continue;
    const file = path === "gitignore.template" ? ".gitignore" :
      path === "gitattributes.template" ? ".gitattributes" : path === "compose.template.yaml" ? "compose.yaml" : path;
    const output = join(target, file);
    await mkdir(dirname(output), { recursive: true });
    let content = await readFile(join(source, path), "utf8");
    if (path === "Cargo.toml") content = cargo.manifest;
    else if (path === "Cargo.lock") content = cargo.lock;
    else if (path === "src/selection.rs") {
      const items = features.map(id => JSON.stringify(id));
      const prefix = "pub const FEATURES: &[&str] = &[";
      const line = prefix + items.join(", ") + "];";
      const selected = items.join(", ").length <= 60 ? line + "\n" : prefix + "\n    " + items.join(",\n    ") + ",\n];\n";
      content = 'pub const STORAGE: &str = "' + storage + '";\n' + selected;
    } else if (path === "docs/openapi.json") {
      const doc = objectRecord(JSON.parse(content), path);
      const paths = objectRecord(doc.paths, path);
      for (const [key, value] of Object.entries(paths)) {
        const feature = objectRecord(value, key)["x-feature"];
        if (feature !== undefined && !features.some(id => id === feature)) delete paths[key];
      }
      content = JSON.stringify(doc, null, 2) + "\n";
    } else if (path.endsWith(".md") || path.endsWith(".rs") || path.endsWith(".sql") || path === "compose.template.yaml") {
      content = variants(stripFeatureMarkers(content, enabled, path).content, selectedVariants);
      if (path.endsWith(".sql") && !content.trim()) continue;
      if (path === "compose.template.yaml") content = compose(content, database);
      if (path === "docs/GUIDEBOOK.md") {
        content += "\n**Active database** `" + database + "` · **Enabled features** " + (features.join(", ") || "none") + "\n";
      }
    }
    await writeFile(output, content, { flag: "wx" });
  }
  const metadata = { schemaVersion: 1, template: descriptor.id, experimental: false,
    ...(values.deployment ? { deployment: values.deployment } : {}),
    databaseProvider: database, mode, features, ...(features.includes("uploads") ? { storage } : {}), source: manifest.source };
  await writeFile(join(target, "backend-template.json"), JSON.stringify(metadata, null, 2) + "\n", { flag: "wx" });
  if (deployment === "microservice") await writeObserver(target);
  const notes = [
    "Compose requires a random hex DB_PASSWORD" + (database === "mysql" ? " and a separate MYSQL_ROOT_PASSWORD." : " and a separate POSTGRES_PASSWORD.") +
      " Keep secrets outside source control. Start with `docker compose up --build -d`. The database stays internal and the API binds to host loopback.",
    deployment === "api-worker" && "Start the worker separately with `docker compose --profile background up -d --build worker`.",
    features.includes("uploads") && "Run `docker compose run --rm api recover-uploads` or `cargo run --locked -- recover-uploads` to retry pending objects.",
    features.includes("auth") && "Set a random JWT_SECRET (32+ bytes). To bootstrap an administrator, provide ADMIN_EMAIL and a random ADMIN_PASSWORD (20 to 72 bytes) only to `cargo run --locked -- seed` or `docker compose --profile seed run --rm seed` after migration.",
    frontend && "The ignored `.env` file already holds random values for all of these, and Compose reads it. The administrator's email and password are in it too. `cargo run` does not read it, so export the values first when you start the backend without Compose.",
    features.includes("uploads") && (storage === "local"
      ? (mode === "docker" ? "Compose persists uploads in its private uploads volume." : "Set UPLOAD_DIR to an existing private absolute directory outside the source tree.")
      : "Provide S3_BUCKET, S3_REGION, S3_ACCESS_KEY and S3_SECRET_KEY through the environment. S3_ENDPOINT is optional."),
    features.includes("redis") && mode === "manual" && "Provide REDIS_URL and an isolated REDIS_NAMESPACE.",
    features.includes("email-worker") && mode === "manual" && "Start `cargo run --locked -- worker` in a separate process. Configure the SMTP sink first.",
    deployment === "microservice" && "See [observer](deployment/OBSERVER.md).",
  ].filter(Boolean).join("\n\n");
  if (deployment) await writeFile(join(target, "DEPLOYMENT.md"), "# " + deployment + "\n\nSee [setup](GETTING-STARTED.md).\n\n" + notes + "\n", { flag: "wx" });
  const start = `# ${name} · Rust Axum\n\nDB_PROVIDER=${database}. ` +
    (mode === "docker" ? "Compose supplies the database URL. Follow the Compose instructions below. " :
      "Set DB_PROVIDER and DATABASE_URL through the environment for a fresh disposable database. Run `cargo run --locked -- migrate` once, then `cargo run --locked`. ") +
    "Check http://127.0.0.1:8080/ready. Stop with Ctrl+C.\n\n" +
    "See the [developer guide](docs/GUIDEBOOK.md) and [codebase map](AGENTS.md#codebase-map).\n";
  await writeFile(join(target, "GETTING-STARTED.md"), start + "\n" + notes + "\n", { flag: "wx" });
  if (frontend) {
    const deploymentName = `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 48)}-${randomBytes(4).toString("hex")}`;
    await writeFile(join(target, ".env"), composeSecrets(deploymentName, database, features), { flag: "wx" });
    await scaffoldFrontend(root, project, frontend, {
      projectName: name, packageName: name.toLowerCase().replace(/[^a-z0-9-]+/g, "-"), deploymentName,
      databaseProvider: database, features,
      backend: {
        label: descriptor.label, composeFile: "compose.yaml", service: "api",
        containerPort: descriptor.defaultPort, hostPort: descriptor.defaultPort,
        ...(features.includes("redis") ? { proxySetting: "TRUST_PROXY_HOPS=1" } : {}),
      },
    });
    const repository = command("git", ["init"], project);
    if (repository.error || repository.status !== 0)
      process.stdout.write("Warning: git init failed; run git init in the project yourself.\n");
  }
  if (plan.save) await saveConfig(project, options);
  if (install) {
    const result = command("cargo", ["fetch", "--locked"], target, true);
    if (result.error || result.status !== 0) throw new Error("Project preserved. Retry cargo fetch --locked in the project.");
    if (frontend) installFrontend(project);
  }
  if (!frontend) {
    process.stdout.write(`Created ${name} (Rust Axum, ${database}). Read GETTING-STARTED.md.\n`);
    return;
  }
  const steps = [
    `cd "${name}/backend"`, "docker compose up --build -d --wait",
    "docker compose --profile seed run --rm seed", ...frontendSteps(!install),
  ];
  process.stdout.write(`\nCreated ${name}. Next steps:\n${steps.join("\n")}\n`);
}

/** Hex values only, because the password becomes part of the database address. */
function composeSecrets(name: string, database: DatabaseProvider, features: readonly FeatureId[]): string {
  const random = () => randomBytes(32).toString("hex");
  return [
    "# Read by Docker Compose. Never commit this file.",
    `COMPOSE_PROJECT_NAME=${name}`,
    "APP_PORT=8080",
    `DB_PASSWORD=${random()}`,
    `${database === "mysql" ? "MYSQL_ROOT_PASSWORD" : "POSTGRES_PASSWORD"}=${random()}`,
    `JWT_SECRET=${random()}`,
    "ADMIN_EMAIL=admin@example.com",
    `ADMIN_PASSWORD=${random()}`,
    ...(features.includes("redis") ? ["RATE_LIMIT_MAX=120", "TRUST_PROXY_HOPS=0"] : []),
    ...(features.includes("uploads") ? ["UPLOAD_MAX_BYTES=10485760"] : []),
    "",
  ].join("\n");
}
