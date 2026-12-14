import { checkDestination } from "./snapshot-destination.mjs";
import { frameworkIds, frameworkList, frameworks } from "../src/frameworks.mjs";
import assert from "node:assert/strict";
import { installedSources } from "./release-gate.mjs";
import { qualityPlan, digest } from "./quality-matrix.mjs";
import { verifyTemplate } from "./verify-published.mjs";
import { verifyModules } from "./verify-modules.mjs";
import { verifyPlanning } from "./verify-planning.mjs";
import { verifyDeployments } from "./verify-deployments.mjs";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import {
  appendFile,
  copyFile,
  mkdir,
  mkdtemp,
  realpath,
  readFile,
  writeFile,
  rm,
  readdir,
  symlink,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { join, resolve, sep } from "node:path";
import { command } from "../dist/process.js";
import { ALL_FEATURES } from "../dist/features.js";
import {
  parseCliArgs,
  parsePort,
  validateProjectName,
  validateGoModule,
} from "../dist/arguments.js";
import { serializeEnvValue } from "../dist/scaffold/env.js";
import { rewriteGoModuleReferences } from "../dist/scaffold/golang.js";
const root = resolve(import.meta.dirname, "..");
const scratch = await mkdtemp(join(tmpdir(), "ridhuan consumer with spaces-"));
const keep = process.argv.includes("--keep");
function run(name, args, cwd = scratch, expected = 0) {
  const result = command(name, args, cwd);
  assert.equal(
    result.status,
    expected,
    `${name} failed: ${result.stderr || result.stdout}`,
  );
  return result.stdout;
}

async function verifyPublishedInventory() {
  const dir = await mkdtemp(join(scratch, "inventory-"));
  await mkdir(join(dir, "docs"));
  const hash = value => createHash("sha256").update(value).digest("hex");
  const source = { dirty: false, commit: "a".repeat(40) };
  const id = "fixture";
  const files = {};
  for (const path of ["AGENTS.md", "CLAUDE.md", "docs/GUIDEBOOK.md"]) {
    await writeFile(join(dir, path), path, { flag: "wx" });
    files[path] = hash(path);
  }
  const manifest = JSON.stringify({ id, schemaVersion: 2, source, files });
  await writeFile(join(dir, "template-manifest.json"), manifest, { flag: "wx" });
  const pin = { id, source, manifestSha256: hash(manifest) };
  assert.equal(verifyTemplate(dir, pin), 3);
  assert.throws(() => verifyTemplate(dir, { ...pin, manifestSha256: hash("different") }), /manifest checksum/);
  await appendFile(join(dir, "AGENTS.md"), "changed");
  assert.throws(() => verifyTemplate(dir, pin), /AGENTS.md/);
  await writeFile(join(dir, "unlisted"), "extra", { flag: "wx" });
  assert.throws(() => verifyTemplate(dir, pin), /unexpected file inventory/);
  await symlink(join(dir, "docs"), join(dir, "linked"), "junction");
  assert.throws(() => verifyTemplate(dir, pin), /regular file/);
  console.log("Published inventory detects changed files, unexpected paths and links");
}

async function verifyAgentGuides(project, id) {
  const agents = await readFile(join(project, "AGENTS.md"), "utf8");
  const claude = await readFile(join(project, "CLAUDE.md"), "utf8");
  const guide = await readFile(join(project, "docs", "GUIDEBOOK.md"), "utf8");
  const readme = await readFile(join(project, "README.md"), "utf8");
  const start = await readFile(join(project, "GETTING-STARTED.md"), "utf8");
  const { features, databaseProvider } = JSON.parse(await readFile(join(project, "backend-template.json"), "utf8"));
  assert(guide.includes(`**Active database** \`${databaseProvider}\` · **Enabled features** ${features.join(", ") || "none"}\n`), id);
  const full = ALL_FEATURES.every(feature => features.includes(feature));
  assert.equal(guide.includes("Do not mount a route"), !full, id);
  if (!full) {
    assert(guide.includes(`payment-lab --template ${id} --database ${databaseProvider} --preset full`), id);
    assert.equal(guide.includes("This project has no RBAC"), !features.includes("rbac"), id);
    assert.equal(guide.split("```").length, 3, id + ": reduced guide leaked full example");
  }
  const headings = guide.split(/\r?\n/).filter(line => line.startsWith("## "));
  assert.deepEqual(headings, ["## Start", "## PaymentHistory walkthrough", "## Verification", "## Operations"], id);
  assert(guide.includes("(../AGENTS.md#codebase-map)") && guide.includes("(../README.md)"), id);
  assert(agents.includes("## Module workflow") && claude.includes("(AGENTS.md#module-workflow)"), id);
  assert(start.includes("(docs/GUIDEBOOK.md)") && start.includes("(AGENTS.md#codebase-map)"), id);
  for (const text of [agents, claude, readme]) {
    assert(text.includes("(docs/GUIDEBOOK.md#paymenthistory-walkthrough)"), id + ": missing module walkthrough link");
  }
  for (const text of [agents, claude]) {
    assert(text.includes("(docs/GUIDEBOOK.md#verification)"), id + ": missing verification link");
  }
  for (const term of ["401", "403", ...frameworks[id].providers]) {
    assert(guide.toLowerCase().includes(term), id + ": incomplete example coverage for " + term);
  }
  const sections = agents.replaceAll("\r\n", "\n").split("\n## ");
  const map = sections.find((section) => section.startsWith("Codebase Map\n"));
  assert(map, `${id}: AGENTS.md is missing its codebase map`);
  assert(!map.includes("@feature:"), `${id}: feature markers remain in the codebase map`);
  assert(claude.includes("(AGENTS.md#codebase-map)"), `${id}: CLAUDE.md must link to the codebase map`);
  assert(claude.includes("(AGENTS.md)"), `${id}: CLAUDE.md must link to the engineering contract`);

  let apiProject;
  let infrastructureProject;
  let javaRoot;
  if (id === "dotnet") {
    const projects = await readdir(join(project, "src"));
    apiProject = projects.find((name) => name.endsWith(".Api"));
    infrastructureProject = projects.find((name) => name.endsWith(".Infrastructure"));
    assert(apiProject && infrastructureProject, "Generated .NET projects are missing");
  } else if (id === "springboot") {
    const source = join("src", "main", "java");
    const files = await readdir(join(project, source), { recursive: true });
    const entry = files.find((file) => file.endsWith(`${sep}BackendApplication.java`));
    assert(entry, "Generated Spring Boot entry point is missing");
    javaRoot = join(source, entry.slice(0, entry.lastIndexOf(sep)));
  }

  let pathCount = 0;
  const fragments = map.split("`");
  for (let index = 1; index < fragments.length; index += 2) {
    const reference = fragments[index];
    if (reference.includes("<")) continue;
    const directory = reference.split("/")[0];
    let path;
    if (["app", "cmd", "contracts", "internal", "routes", "src", "stubs"].includes(directory)) {
      path = reference;
    } else if (javaRoot && (["config", "notifications", "operations", "platform"].includes(directory) || reference === "BackendApplication.java")) {
      path = join(javaRoot, reference);
    } else if (apiProject && ["Controllers", "Endpoints", "Middleware"].includes(directory)) {
      path = join("src", apiProject, reference);
    } else if (infrastructureProject && ["Jobs", "Observability", "Persistence", "Storage"].includes(directory)) {
      path = join("src", infrastructureProject, reference);
    }
    if (path === undefined) continue;
    assert(existsSync(join(project, path)), `${id}: AGENTS.md references missing path ${path}`);
    pathCount++;
  }
  assert(pathCount > 0, `${id}: codebase map has no source paths`);
  return map;
}
try {
  const snapshot = await realpath(await mkdtemp(join(scratch, "snapshot-")));
  const allowed = new Set(["guide.md"]);
  await writeFile(join(snapshot, "guide.md"), "original");
  await checkDestination(snapshot, allowed);
  await assert.rejects(checkDestination(snapshot, new Set()), /unexpected or linked/);
  await symlink(await mkdtemp(join(scratch, "other-")), join(snapshot, "link"), "junction");
  await assert.rejects(checkDestination(snapshot, allowed), /linked/);
  assert.equal(await readFile(join(snapshot, "guide.md"), "utf8"), "original");
  for (const { id, aliases } of frameworkList) {
    for (const alias of [id, ...aliases]) assert.equal(parseCliArgs(["-t", alias]).template, id);
  }
  for (const name of ["constructor", "__proto__", "toString"])
    assert.throws(() => parseCliArgs(["-t", name]), /Unknown template/);
  const asset = process.env.CLI_TARBALL;
  const pack = asset
    ? undefined
    : JSON.parse(
        run(
          "npm",
          ["pack", "--ignore-scripts", "--json", "--pack-destination", scratch],
          root,
        ),
      )[0];
  if (pack) {
    const paths = pack.files.map((file) => file.path);
    assert(paths.includes("dist/bin/index.js"));
    assert(paths.includes("dist/framework-manifest.json"));
    assert(
      !paths.some((path) =>
        /(^|\/)(?:\.env|node_modules|\.git|obj|\.venv|__pycache__)(\/|$)/.test(
          path,
        ),
      ),
    );
    for (const id of frameworkIds)
      for (const file of [
        "gitignore.template",
        "LICENSE",
        "template-manifest.json",
        "template-features.json",
      ])
        assert(paths.includes(`templates/${id}/${file}`));
    assert(
      paths.includes(
        "templates/dotnet/tools/ModularBackend.Migrator/ModularBackend.Migrator.csproj",
      ),
    );
  }
  const tarball = asset ? resolve(asset) : join(scratch, pack.filename);
  await writeFile(
    join(scratch, "package.json"),
    '{"name":"consumer-verification","private":true}\n',
  );
  run("npm", [
    "install",
    "--ignore-scripts",
    "--no-audit",
    "--no-fund",
    tarball,
  ]);
  const installed = join(scratch, "node_modules/create-ridhuan-backend");
  const catalog = JSON.parse(await readFile(join(installed, "dist/framework-manifest.json"), "utf8"));
  assert.equal(catalog.schemaVersion, 1);
  assert.deepEqual(catalog.frameworks.map(entry => entry.id).sort(), [...frameworkIds].sort());
  for (const entry of [...catalog.frameworks, ...catalog.experimental]) {
    const snapshot = await readFile(join(installed, "templates", entry.id, "template-manifest.json"));
    assert.deepEqual(JSON.parse(snapshot).source, entry.source, entry.id + " catalog source drift");
    assert.equal(entry.manifestSha256, createHash("sha256").update(snapshot).digest("hex"));
  }
  const privateValues = [];
  for (const repository of frameworkList.map(item => item.source)) {
    let localEnv;
    try {
      localEnv = await readFile(join(root, "..", repository, ".env"), "utf8");
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT")
        continue;
      throw error;
    }
    for (const line of localEnv.split(/\r?\n/)) {
      const split = line.indexOf("=");
      if (
        split < 1 ||
        !/SECRET|PASSWORD|TOKEN/i.test(line.slice(0, split)) ||
        line.trimStart().startsWith("#")
      )
        continue;
      let value = line.slice(split + 1).trim();
      if (value.startsWith('"') && value.endsWith('"'))
        value = JSON.parse(value.replaceAll("\\$", "$"));
      else if (value.startsWith("'") && value.endsWith("'"))
        value = value.slice(1, -1).replaceAll("\\'", "'");
      if (
        value.length >= 12 &&
        !/change_this|replace|example|change_me|fixture|development|your[_-]/i.test(
          value,
        )
      )
        privateValues.push(value);
    }
  }
  const checkPrivateValues = (content) => {
    for (const value of privateValues)
      assert(
        !content.includes(value),
        "Local private credential in installed tarball",
      );
  };
  for (const file of ["package.json", "README.md", "LICENSE"])
    checkPrivateValues(await readFile(join(installed, file), "utf8"));
  let snapshotFiles = 0;
  for (const id of [...frameworkIds, ...catalog.experimental.map(item => item.id)]) {
    const template = join(installed, "templates", id);
    const manifest = JSON.parse(
      await readFile(join(template, "template-manifest.json"), "utf8"),
    );
    assert.equal(manifest.schemaVersion, 2);
    assert.equal(manifest.id, id);
    const files = [];
    async function inventory(directory, prefix = "") {
      for (const entry of await readdir(directory, { withFileTypes: true })) {
        assert(!entry.isSymbolicLink(), "Snapshot contains a symbolic link");
        const path = prefix + entry.name;
        if (entry.isDirectory())
          await inventory(join(directory, entry.name), path + "/");
        else if (path !== "template-manifest.json") files.push(path);
      }
    }
    await inventory(template);
    assert.deepEqual(
      files.sort(),
      Object.keys(manifest.files).sort(),
      "Snapshot inventory differs from its manifest",
    );
    for (const file of files) {
      assert(
        !/(^|\/)(?:\.env|node_modules|\.git|obj|\.venv|__pycache__|\.pytest_cache)(\/|$)/.test(
          file,
        ),
        "Local artifact in snapshot",
      );
      assert(
        !/^(?:uploads|bin|artifacts|\.tmp)\//.test(file),
        "Runtime artifact in snapshot",
      );
      const content = await readFile(join(template, file));
      checkPrivateValues(content.toString("utf8"));
      assert.equal(
        createHash("sha256").update(content).digest("hex"),
        manifest.files[file],
        `${id}/${file} checksum mismatch`,
      );
      assert(
        !/-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/.test(
          content.toString("utf8"),
        ),
        "Private key in snapshot",
      );
      snapshotFiles++;
    }
  }
  console.log(
    `Installed tarball inventory, ${snapshotFiles} snapshot checksums, ${privateValues.length} private-value checks and local/private-key exclusion passed`,
  );
  const executable = join(
    scratch,
    "node_modules/create-ridhuan-backend/dist/bin/index.js",
  );
  assert.deepEqual(catalog.experimental.map(item => item.id), ["rust"]);
  await verifyPublishedInventory();
  await verifyModules({ scratch, executable, catalog, run });
  await verifyPlanning({ scratch, executable, catalog, run });
  await verifyDeployments({ scratch, executable, catalog, run });
  const [rust] = catalog.experimental;
  assert.deepEqual(rust.providers, ["postgresql", "mysql"]);
  assert.deepEqual(rust.presets, ["minimal", "auth-rbac", "full"]);
  assert.deepEqual(rust.features, catalog.frameworks[0].features);
  const experimentalCases = [];
  for (const database of rust.providers) {
    const name = "pilot-" + database;
    const args = [executable, name, "--experimental", "--template", "rust", "--database", database, "--no-install"];
    run(process.execPath, args);
    const project = join(scratch, name);
    const meta = JSON.parse(await readFile(join(project, "backend-template.json"), "utf8"));
    assert.equal(meta.databaseProvider, database);
    assert.equal(meta.experimental, true);
    assert.deepEqual(meta.features, []);
    assert.deepEqual(meta.source, rust.source);
    for (const file of [...rust.guides, "Cargo.lock", ".gitignore", ".gitattributes", "docs/openapi.json",
      "src/store.rs", "scripts/smoke.py", "migrations/" + database + "/0001_catalog.sql"]) {
      assert(existsSync(join(project, file)), file);
    }
    assert((await readFile(join(project, "GETTING-STARTED.md"), "utf8")).includes("DB_PROVIDER=" + database));
    assert(!existsSync(join(project, "src/identity.rs")));
    assert(!existsSync(join(project, "cargo-profiles.json")));
    assert(!(await readFile(join(project, "Cargo.toml"), "utf8")).includes("jsonwebtoken ="));
    assert(!(await readFile(join(project, "Cargo.lock"), "utf8")).includes('name = "jsonwebtoken"'));
    assert(!(await readFile(join(project, "compose.yaml"), "utf8")).includes("JWT_SECRET"));
    experimentalCases.push({ backend: rust.id, database, profile: "minimal", features: meta.features });
    for (const [profile, flags, expected] of [
      ["auth-rbac", ["--preset", "auth-rbac"], ["auth", "rbac"]],
      ["limited", ["--features", "notifications", "--deployment", "microservice"], ["auth", "notifications"]],
      ["s3", ["--features", "uploads", "--storage", "s3"], ["auth", "uploads"]],
      ["full", ["--preset", "full", "--mode", "docker", "--deployment", "api-worker"], rust.features],
    ]) {
      const target = name + "-" + profile;
      const options = ["--experimental", "-t", "rust", "--database", database, "--no-install", "--save-config", ...flags];
      run(process.execPath, [executable, target, ...options]);
      const read = file => readFile(join(scratch, target, file), "utf8");
      const marker = JSON.parse(await read("backend-template.json"));
      assert.deepEqual(marker.features, expected);
      assert.equal(marker.databaseProvider, database);
      assert.deepEqual(marker.source, rust.source);
      if (profile === "s3") assert.equal(marker.storage, "s3");
      for (const path of rust.guides) assert((await read(path)).length > 0);
      const paths = JSON.parse(await read("docs/openapi.json")).paths;
      const guide = await read("AGENTS.md");
      assert(!guide.includes("@feature:"));
      for (const feature of rust.features) assert.equal(guide.includes("**" + feature + "**"), expected.includes(feature));
      const compose = await read("compose.yaml");
      assert(!compose.includes("@variant:") && !compose.includes("__DB_"));
      for (const [id, file, dep] of [["uploads","files","object_store"],["email-worker","mail","lettre"],["notifications","messages","tokio-stream"]]) {
        assert.equal(existsSync(join(scratch,target,"src",file+".rs")), expected.includes(id));
        assert.equal((await read("Cargo.toml")).includes("\n"+dep+" ="),expected.includes(id));
      }
      assert.equal(Boolean(paths["/api/roles"]), expected.includes("rbac"));
      assert.equal(Boolean(paths["/api/notifications"]), expected.includes("notifications"));
      assert.equal(existsSync(join(scratch, target, "deployment/observer.mjs")), profile === "limited");
      run(process.execPath, [executable, target + "-copy", "--experimental", "--regenerate", target]);
      experimentalCases.push({ backend: rust.id, database, profile, features: marker.features });
      assert.equal(await read("src/selection.rs"), await readFile(join(scratch, target + "-copy", "src/selection.rs"), "utf8"));
    }
    await writeFile(join(project, "README.md"), "preserve edits");
    run(process.execPath, args, scratch, 1);
    assert.equal(await readFile(join(project, "README.md"), "utf8"), "preserve edits");
  }
  for (const flags of [
    ["--features", "unknown"], ["--preset", "invalid"], ["--preset", "full", "--features", "auth"],
    ["--database", "sqlite"], ["--redis"], ["--mode", "unsupported"],
    ["--preset", "full", "--preset", "minimal"],
  ]) {
    run(process.execPath, [executable, "unsupported-rust", "--experimental", "--template", "rust", ...flags], scratch, 1);
    assert(!existsSync(join(scratch, "unsupported-rust")));
  }
  run(process.execPath, [executable, "opt-in-required", "--template", "rust", "--yes", "--no-install"], scratch, 1);
  assert(!existsSync(join(scratch, "opt-in-required")));
  for (const database of ["postgresql", "mysql"]) {
    for (const [option, maximum] of [
      ["--db-user", database === "mysql" ? 32 : 63],
      ["--db-name", database === "mysql" ? 64 : 63],
    ]) {
      const name = `boundary-${database}-${option.slice(2)}`;
      run(process.execPath, [
        executable,
        name,
        "--database",
        database,
        option,
        "a".repeat(maximum),
        "--yes",
        "--no-install",
      ]);
      const rejected = name + "-invalid";
      const result = command(process.execPath, [
        executable,
        rejected,
        "--database",
        database,
        option,
        "a".repeat(maximum + 1),
        "--yes",
      ]);
      assert.notEqual(result.status, 0);
      assert.match(
        result.stderr,
        new RegExp(`${database}.*maximum ${maximum}`),
      );
      assert(
        !(await readdir(scratch)).includes(rejected),
        "Invalid identifier created a project folder",
      );
    }
  }
  assert.match(
    run(process.execPath, [executable, "--help"]),
    /npm create.+ -- /,
  );
  assert.match(
    run(process.execPath, [executable, "--version"]),
    /^\d+\.\d+\.\d+/,
  );
  const promptModule = pathToFileURL(
    join(scratch, "node_modules/create-ridhuan-backend/dist/prompts/select.js"),
  ).href;
  const cancellation = command(
    process.execPath,
    [
      "--input-type=module",
      "--eval",
      `import { selectPrompt } from ${JSON.stringify(promptModule)};Object.defineProperty(process.stdin,'isTTY',{value:true});process.stdin.setRawMode=()=>process.stdin;selectPrompt('Cancel fixture',[{label:'Continue',value:true}]);process.stdin.emit('data',Buffer.from([3]));`,
    ],
    scratch,
  );
  assert.equal(cancellation.status, 130);
  assert.match(cancellation.stdout, /Aborted/);

  for (const args of [
    ["--database", "sqlite"],
    ["--template", "unknown"],
    ["--port", "3000bad"],
    ["--port", "65536"],
    ["--unknown"],
    ["../escape"],
    ["CON"],
    ["bad", "--template", "go", "--go-module", "../bad"],
  ])
    assert.notEqual(
      command(
        process.execPath,
        [executable, ...args, "--yes", "--no-install"],
        scratch,
      ).status,
      0,
    );
  assert.throws(() => parsePort("3.14", "port"));
  assert.throws(() => validateProjectName("bad."));
  assert.throws(() => validateGoModule("foo/../bar"));
  assert.throws(() => parseCliArgs(["--redis", "--no-redis"]));
  assert.throws(() => serializeEnvValue("line\nbreak"));
  assert.equal(
    rewriteGoModuleReferences(
      'module github.com/RidhuanDEV/golang-backend\nimport "github.com/RidhuanDEV/golang-backend/internal/auth"\n`github.com/RidhuanDEV/golang-backend/internal/app`',
      "github.com/RidhuanDEV/golang-backend",
      "example.org/team/app",
    ),
    'module example.org/team/app\nimport "example.org/team/app/internal/auth"\n`example.org/team/app/internal/app`',
  );
  for (const unchanged of [
    "https://github.com/RidhuanDEV/golang-backend",
    "https://github.com/RidhuanDEV/golang-backend.git",
    "https://github.com/RidhuanDEV/golang-backend/actions/workflows/ci.yml/badge.svg?branch=main",
    "github.com/RidhuanDEV/golang-backend-extra",
  ]) {
    assert.equal(
      rewriteGoModuleReferences(
        unchanged,
        "github.com/RidhuanDEV/golang-backend",
        "example.org/team/app",
      ),
      unchanged,
    );
  }
  const plan = qualityPlan(catalog);
  const verified = new Set();
  function record(project, marker) {
    assert(project, "Unexpected generated project");
    assert.equal(marker.template, project.backend);
    assert.equal(marker.databaseProvider, project.database);
    assert.deepEqual(marker.features, project.features);
    assert(!verified.has(project));
    verified.add(project);
  }
  const fixtures = frameworkList.flatMap(({id, fixture, defaultPort, providers}) =>
    providers.map(database => [id, database === "mysql" ? fixture + "-mysql" : fixture, defaultPort, database]),
  );
  for (const [id, name, port, database] of fixtures) {
    run(process.execPath, [
      executable,
      name,
      "--template",
      id,
      "--database",
      database,
      "--yes",
      "--no-install",
    ]);
    const project = join(scratch, name),
      env = await readFile(join(project, ".env"), "utf8");
    assert.match(env, new RegExp(`^APP_PORT=${port}$`, "m"));
    assert.match(
      env,
      new RegExp(
        `^${id === "dotnet" ? "Database__Provider" : "DB_PROVIDER"}=${database}$`,
        "m",
      ),
    );
    const marker = JSON.parse(
      await readFile(join(project, "backend-template.json"), "utf8"),
    );
    assert.equal(marker.databaseProvider, database);
    if (id === "golang") {
      assert.equal(
        marker.source.repository,
        "https://github.com/RidhuanDEV/golang-backend.git",
      );
    }
    assert.match(
      env,
      id === "dotnet"
        ? /^Upload__AccessKey=[0-9a-f]{32}$/m
        : /^S3_ACCESS_KEY_ID=[0-9a-f]{32}$/m,
      `${id}/${database}: default S3 access key must be a random 32-char hex string`,
    );
    const compose = await readFile(
      join(
        project,
        frameworks[id].composeFile,
      ),
      "utf8",
    );
    if (id !== "dotnet") {
      const initializer = id === "springboot"
        ? compose
        : await readFile(join(project, "scripts/init-bucket.sh"), "utf8");
      assert.match(initializer, /mc alias set -- (?:dev|local) http:\/\/minio:9000/,
        `${id}/${database}: credentials must follow the MinIO option terminator`);
      assert.doesNotMatch(initializer, /mc alias set (?!--)/);
      if (process.env.RIDHUAN_S3_SECRET_KEY)
        assert(env.includes(`S3_SECRET_ACCESS_KEY=${serializeEnvValue(process.env.RIDHUAN_S3_SECRET_KEY)}`),
          `${id}/${database}: supplied S3 credential must be preserved`);
    }
    assert.match(
      compose,
      new RegExp(`^  ${database === "mysql" ? "mysql" : "postgres"}:`, "m"),
    );
    if (database === "mysql") {
      assert.match(env, /^MYSQL_PORT=3306$/m);
      if (id !== "springboot" && id !== "laravel") assert(!/^POSTGRES_PORT=/m.test(env));
    }
    if (id === "fastapi") {
      assert.match(
        await readFile(join(project, "pyproject.toml"), "utf8"),
        new RegExp(`name = "${name}"`),
      );
      assert.match(
        await readFile(join(project, "uv.lock"), "utf8"),
        new RegExp(`name = "${name}"`),
      );
    }
    if (id !== "dotnet") assert.match(env, new RegExp(`^PORT=${port}$`, "m"));
    assert.equal(run("git", ["check-ignore", ".env"], project).trim(), ".env");
    assert(!run("git", ["add", "--dry-run", "."], project).includes("'.env'"));
    const files = await readdir(project);
    const shipped = (await readdir(project, { recursive: true })).filter(
      (file) =>
        !/^(?:node_modules|vendor)[\\/]/.test(file) &&
        /(?:^|[\\/])git(?:ignore|attributes)\.template$/.test(file),
    );
    assert.deepEqual(shipped, [], "Shipped git metadata was not restored");
    assert(files.includes(".gitattributes"));
    if (id === "laravel")
      for (const directory of ["storage", "bootstrap/cache", "database"])
        assert(
          run("git", ["ls-files", "--others", "--exclude-standard", "--", `${directory}/.gitignore`], project).trim() ===
            `${directory}/.gitignore`,
          `${directory}/.gitignore must be committable so a clone keeps the directory`,
        );
    assert(!files.includes("node_modules"));
    await verifyAgentGuides(project, id);
    record(plan.find(row => row.backend === id && row.database === database && row.profile === "full"), marker);
    assert(
      !files.includes("template-manifest.json"),
      `${id}/${database}: stale template-manifest.json must not remain in generated project`,
    );
    const guide = await readFile(join(project, "GETTING-STARTED.md"), "utf8");
    assert.match(guide, /migrat/i);
    assert.match(guide, new RegExp(`localhost:${port}`));
    if (["nestjs", "express-typescript"].includes(id)) {
      const pkg = JSON.parse(
          await readFile(join(project, "package.json"), "utf8"),
        ),
        lock = JSON.parse(
          await readFile(join(project, "package-lock.json"), "utf8"),
        );
      assert.equal(pkg.name, lock.name);
      assert.equal(pkg.name, lock.packages[""].name);
      assert.match(
        pkg.scripts.prebuild ?? pkg.scripts.build,
        /prisma.*generate/,
      );
      assert(!pkg.scripts["verify:template"].includes("verify-package"));
    }
    assert.notEqual(
      command(
        process.execPath,
        [executable, name, "--yes", "--no-install"],
        scratch,
      ).status,
      0,
    );
    assert.equal(await readFile(join(project, ".env"), "utf8"), env);
    console.log(
      `${id}/${database}: tarball generation, defaults, lockfiles and secret ignore passed`,
    );
  }
  for (const [id, , , database] of fixtures) {
    run("npm", [
      "exec",
      "--offline",
      "--",
      "create-ridhuan-backend",
      `exec-${id}-${database}`,
      "--template",
      id,
      "--database",
      database,
      "--yes",
      "--no-install",
    ]);
    run("npm", [
      "create",
      "ridhuan-backend",
      `create-${id}-${database}`,
      "--offline",
      "--",
      "--template",
      id,
      "--database",
      database,
      "--yes",
      "--no-install",
    ]);
  }
  const missingTool = command(
    process.execPath,
    [executable, "missing-tool", "--template", "go", "--yes"],
    scratch,
    false,
    { PATH: "" },
  );
  assert.notEqual(missingTool.status, 0);
  assert.match(missingTool.stderr, /go is missing/);
  assert(!(await readdir(scratch)).includes("missing-tool"));
  const failedInstaller = join(scratch, "npm-cli.js");
  await writeFile(
    failedInstaller,
    `if(process.argv.includes('--version'))console.log('11.16.0');else process.exit(42);`,
  );
  const failedInstall = command(
    process.execPath,
    [executable, "retry-project", "--template", "express", "--yes"],
    scratch,
    false,
    { npm_execpath: failedInstaller },
  );
  assert.notEqual(failedInstall.status, 0);
  assert.match(failedInstall.stderr, /files and secrets are preserved/);
  assert.equal(
    run("git", ["check-ignore", ".env"], join(scratch, "retry-project")).trim(),
    ".env",
  );
  await symlink(
    join(scratch, "custom-go"),
    join(scratch, "linked-project"),
    process.platform === "win32" ? "junction" : "dir",
  );
  assert.notEqual(
    command(
      process.execPath,
      [executable, "linked-project", "--yes", "--no-install"],
      scratch,
    ).status,
    0,
  );
  run(process.execPath, [
    executable,
    "custom-options",
    "--template",
    "go",
    "--port",
    "4567",
    "--redis",
    "--storage",
    "s3",
    "--go-module",
    "example.org/team/custom-api",
    "--yes",
    "--no-install",
  ]);
  const custom = await readFile(join(scratch, "custom-options/.env"), "utf8");
  assert.match(custom, /^PORT=4567$/m);
  assert.match(custom, /^COMPOSE_PROFILES=redis,minio$/m);
  assert.match(
    await readFile(join(scratch, "custom-options/go.mod"), "utf8"),
    /^module example.org\/team\/custom-api/m,
  );
  const customGoMain = await readFile(
    join(scratch, "custom-options/cmd/api/main.go"),
    "utf8",
  );
  assert.match(customGoMain, /"example\.org\/team\/custom-api\//);
  assert.doesNotMatch(customGoMain, /github\.com\/RidhuanDEV\/golang-backend/);
  const customGoProvenance = JSON.parse(
    await readFile(join(scratch, "custom-options/backend-template.json"), "utf8"),
  );
  assert.equal(
    customGoProvenance.source.repository,
    "https://github.com/RidhuanDEV/golang-backend.git",
  );
  const customGoReadme = await readFile(
    join(scratch, "custom-options/README.md"),
    "utf8",
  );
  assert(
    customGoReadme.includes("https://github.com/RidhuanDEV/golang-backend"),
    "Go README must preserve upstream GitHub URLs",
  );
  assert.doesNotMatch(customGoReadme, /https:\/\/example\.org\/team\/custom-api/);
  const customGoReference = await readFile(
    join(scratch, "custom-options/docs/REFERENCE.md"),
    "utf8",
  );
  assert(
    customGoReference.includes("https://github.com/RidhuanDEV/golang-backend.git"),
    "Go docs/REFERENCE.md must preserve upstream clone URL",
  );

  for (const [folder, javaPackage, expectedGroupId, topLevelDirs] of [
    ["spring-parent-pkg", "com.example", "com", ["com"]],
    [
      "spring-child-pkg",
      "com.example.backend.api",
      "com.example.backend",
      ["com"],
    ],
    ["spring-disjoint-pkg", "org.acme.app", "org.acme", ["org"]],
  ]) {
    run(process.execPath, [
      executable,
      folder,
      "--template",
      "springboot",
      "--java-package",
      javaPackage,
      "--yes",
      "--no-install",
    ]);
    const pkgPath = join(...javaPackage.split("."));
    const appJava = await readFile(
      join(scratch, folder, "src/main/java", pkgPath, "BackendApplication.java"),
      "utf8",
    );
    assert.match(appJava, new RegExp(`^package ${javaPackage.replaceAll(".", "\\.")};$`, "m"));
    assert.deepEqual(
      await readdir(join(scratch, folder, "src/main/java")),
      topLevelDirs,
      `${folder}: unexpected leftover directories in src/main/java`,
    );
    assert.deepEqual(
      await readdir(join(scratch, folder, "src/test/java")),
      topLevelDirs,
      `${folder}: unexpected leftover directories in src/test/java`,
    );
    assert((await readdir(join(scratch, folder, "src/test/java", pkgPath))).length > 0);
    if (javaPackage === "com.example") {
      assert(
        !(await readdir(join(scratch, folder, "src/main/java/com/example"))).includes(
          "backend",
        ),
        "spring-parent-pkg: original backend directory must not remain under com/example",
      );
    }
    const pom = await readFile(join(scratch, folder, "pom.xml"), "utf8");
    assert(pom.includes(`<groupId>${expectedGroupId}</groupId>`));
    assert(pom.includes(`<mainClass>${javaPackage}.BackendApplication</mainClass>`));
  }

  const invalidS3Endpoint = command(
    process.execPath,
    [
      executable,
      "invalid-s3-endpoint",
      "--template",
      "express",
      "--storage",
      "s3",
      "--s3-endpoint",
      "not-a-url",
      "--yes",
      "--no-install",
    ],
    scratch,
  );
  assert.notEqual(invalidS3Endpoint.status, 0);
  assert.match(
    invalidS3Endpoint.stderr,
    /S3 endpoint must be a valid HTTP\(S\) URL without credentials/,
  );
  assert.doesNotMatch(invalidS3Endpoint.stderr, /TypeError|Invalid URL/);
  assert(!(await readdir(scratch)).includes("invalid-s3-endpoint"));

  const invalidS3Docker = command(
    process.execPath,
    [
      executable,
      "invalid-s3-docker",
      "--template",
      "express",
      "--storage",
      "s3",
      "--s3-docker-endpoint",
      "ftp://objects.example.test",
      "--yes",
      "--no-install",
    ],
    scratch,
  );
  assert.notEqual(invalidS3Docker.status, 0);
  assert.match(
    invalidS3Docker.stderr,
    /S3 Docker endpoint must be an HTTP\(S\) URL without credentials/,
  );
  assert(!(await readdir(scratch)).includes("invalid-s3-docker"));

  const emptyEnvSecrets = command(
    process.execPath,
    [
      executable,
      "empty-env-secrets",
      "--template",
      "express",
      "--storage",
      "s3",
      "--yes",
      "--no-install",
    ],
    scratch,
    false,
    { RIDHUAN_DB_PASSWORD: "", RIDHUAN_S3_SECRET_KEY: "" },
  );
  assert.equal(
    emptyEnvSecrets.status,
    0,
    `Empty env secret fallback failed: ${emptyEnvSecrets.stderr || emptyEnvSecrets.stdout}`,
  );
  const emptyEnvFile = await readFile(
    join(scratch, "empty-env-secrets/.env"),
    "utf8",
  );
  assert.match(emptyEnvFile, /^POSTGRES_PASSWORD=[A-Za-z0-9_-]{20,}$/m);
  assert.match(emptyEnvFile, /^S3_SECRET_ACCESS_KEY=[A-Za-z0-9_-]{20,}$/m);
  assert.match(emptyEnvFile, /^S3_ACCESS_KEY_ID=[0-9a-f]{32}$/m);
  const provider = [
    "provider-net",
    "--template",
    "dotnet",
    "--port",
    "54321",
    "--storage",
    "s3",
    "--s3-endpoint",
    "https://objects.example.test",
    "--s3-region",
    "ap-southeast-3",
    "--s3-access-key",
    "custom-access",
    "--s3-bucket",
    "custom-bucket",
    "--yes",
    "--no-install",
  ];
  run(process.execPath, [executable, ...provider]);
  const providerEnv = await readFile(
    join(scratch, "provider-net/.env"),
    "utf8",
  );
  assert.match(
    providerEnv,
    /^S3_ENDPOINT_DOCKER=https:\/\/objects.example.test$/m,
  );
  assert.match(providerEnv, /^Upload__Region=ap-southeast-3$/m);
  assert.match(providerEnv, /^Upload__AccessKey=custom-access$/m);
  assert.match(providerEnv, /^COMPOSE_PROFILES=$/m);
  assert.match(
    await readFile(
      join(
        scratch,
        "provider-net/src/ProviderNet.Api/Properties/launchSettings.json",
      ),
      "utf8",
    ),
    /54321/,
  );
  console.log(
    "Invalid input, overwrite, missing tool, install recovery, custom provider, npm exec and npm create passed",
  );

  // Dynamic composable feature pruning E2E checks (Express + FastAPI pilots)
  run(process.execPath, [
    executable,
    "mod-express-rbac",
    "--template",
    "express-typescript",
    "--preset",
    "auth-rbac",
    "--yes",
    "--no-install",
  ]);
  const exRbacDir = join(scratch, "mod-express-rbac");
  const exRbacMeta = JSON.parse(await readFile(join(exRbacDir, "backend-template.json"), "utf8"));
  assert.deepEqual(exRbacMeta.features, ["auth", "rbac"]);
  assert(existsSync(join(exRbacDir, "src/modules/auth/auth.routes.ts")));
  assert(existsSync(join(exRbacDir, "src/modules/roles/role.routes.ts")));
  assert(!existsSync(join(exRbacDir, "src/modules/upload")));
  assert(!existsSync(join(exRbacDir, "src/modules/notifications")));
  assert(!existsSync(join(exRbacDir, "src/core/audit")));
  assert(!existsSync(join(exRbacDir, "src/scripts/email-worker.ts")));
  assert(!existsSync(join(exRbacDir, "template-features.json")));
  const exRbacPkg = JSON.parse(await readFile(join(exRbacDir, "package.json"), "utf8"));
  assert(!("multer" in exRbacPkg.dependencies));
  assert(!("nodemailer" in exRbacPkg.dependencies));
  assert(!("ioredis" in exRbacPkg.dependencies));
  const exRbacApp = await readFile(join(exRbacDir, "src/app.ts"), "utf8");
  assert(!exRbacApp.includes("@feature:"));

  run(process.execPath, [
    executable,
    "mod-express-uploads",
    "--template",
    "express-typescript",
    "--features",
    "uploads",
    "--yes",
    "--no-install",
  ]);
  const exUpMeta = JSON.parse(
    await readFile(join(scratch, "mod-express-uploads/backend-template.json"), "utf8"),
  );
  assert.deepEqual(exUpMeta.features, ["auth", "uploads"]);
  assert(existsSync(join(scratch, "mod-express-uploads/src/modules/upload/upload.service.ts")));
  assert(!existsSync(join(scratch, "mod-express-uploads/src/modules/roles")));
  assert(!existsSync(join(scratch, "mod-express-uploads/src/modules/notifications")));

  run(process.execPath, [
    executable,
    "mod-express-redis",
    "--template",
    "express-typescript",
    "--features",
    "redis",
    "--yes",
    "--no-install",
  ]);
  const exRedisMeta = JSON.parse(
    await readFile(join(scratch, "mod-express-redis/backend-template.json"), "utf8"),
  );
  assert.deepEqual(exRedisMeta.features, ["redis"]);
  assert(existsSync(join(scratch, "mod-express-redis/src/config/redis.ts")));
  assert(!existsSync(join(scratch, "mod-express-redis/src/modules/auth")));
  const exRedisGuide = await readFile(join(scratch, "mod-express-redis/GETTING-STARTED.md"), "utf8");
  assert(!exRedisGuide.includes("npm run seed"));
  assert(!exRedisGuide.includes("npm run worker"));

  for (const id of ["express-typescript", "nestjs"]) {
    const name = `${id}-minimal-mysql`;
    run(process.execPath, [
      executable, name, "--template", id, "--database", "mysql",
      "--preset", "minimal", "--yes", "--no-install",
    ]);
    const migrations = join(scratch, name, "prisma/mysql/migrations");
    const initial = await readFile(join(migrations, "20261001000000_init/migration.sql"), "utf8");
    assert.equal(initial.trim(), "DO 0;", `${id} minimal MySQL initial migration`);
    const hardening = await readFile(join(migrations, "20261002000000_hardening/migration.sql"), "utf8");
    assert.equal(hardening.trim().split("\n").at(-1), "DO 0;", `${id} minimal MySQL hardening migration`);
  }

  run(process.execPath, [
    executable,
    "mod-fastapi-min",
    "--template",
    "fastapi",
    "--preset",
    "minimal",
    "--yes",
    "--no-install",
  ]);
  const faMinMeta = JSON.parse(
    await readFile(join(scratch, "mod-fastapi-min/backend-template.json"), "utf8"),
  );
  assert.deepEqual(faMinMeta.features, []);
  assert(existsSync(join(scratch, "mod-fastapi-min/src/app/modules/probes/router.py")));
  assert(!existsSync(join(scratch, "mod-fastapi-min/src/app/modules/auth")));
  assert(!existsSync(join(scratch, "mod-fastapi-min/src/app/modules/uploads")));
  assert(!existsSync(join(scratch, "mod-fastapi-min/src/app/platform/audit")));
  assert(!existsSync(join(scratch, "mod-fastapi-min/template-features.json")));
  const faMinMain = await readFile(join(scratch, "mod-fastapi-min/src/app/main.py"), "utf8");
  assert(!faMinMain.includes("@feature:"));

  run(process.execPath, [
    executable,
    "mod-fastapi-email",
    "--template",
    "fastapi",
    "--features",
    "email-worker",
    "--yes",
    "--no-install",
  ]);
  const faEmailMeta = JSON.parse(
    await readFile(join(scratch, "mod-fastapi-email/backend-template.json"), "utf8"),
  );
  assert.deepEqual(faEmailMeta.features, ["auth", "notifications", "email-worker"]);
  assert(existsSync(join(scratch, "mod-fastapi-email/src/app/platform/mail/service.py")));
  assert(!existsSync(join(scratch, "mod-fastapi-email/src/app/modules/roles")));
  assert(!existsSync(join(scratch, "mod-fastapi-email/src/app/modules/uploads")));

  // Dynamic composable feature pruning E2E checks across all 7 stacks
  run(process.execPath, [
    executable,
    "mod-nestjs-rbac",
    "--template",
    "nestjs",
    "--preset",
    "auth-rbac",
    "--yes",
    "--no-install",
  ]);
  const nestRbacDir = join(scratch, "mod-nestjs-rbac");
  const nestRbacMeta = JSON.parse(await readFile(join(nestRbacDir, "backend-template.json"), "utf8"));
  assert.deepEqual(nestRbacMeta.features, ["auth", "rbac"]);
  assert(existsSync(join(nestRbacDir, "src/modules/auth/auth.module.ts")));
  assert(existsSync(join(nestRbacDir, "src/modules/roles/roles.module.ts")));
  assert(!existsSync(join(nestRbacDir, "src/modules/uploads")));
  assert(!existsSync(join(nestRbacDir, "src/modules/notifications")));
  assert(!existsSync(join(nestRbacDir, "template-features.json")));
  assert(!(await readFile(join(nestRbacDir, "src/app.module.ts"), "utf8")).includes("@feature:"));

  run(process.execPath, [
    executable,
    "mod-go-min",
    "--template",
    "golang",
    "--preset",
    "minimal",
    "--yes",
    "--no-install",
  ]);
  const goMinDir = join(scratch, "mod-go-min");
  const goMinMeta = JSON.parse(await readFile(join(goMinDir, "backend-template.json"), "utf8"));
  assert.deepEqual(goMinMeta.features, []);
  assert(!existsSync(join(goMinDir, "internal/auth")));
  assert(!existsSync(join(goMinDir, "internal/uploads")));
  assert(!existsSync(join(goMinDir, "template-features.json")));
  assert(!(await readFile(join(goMinDir, "internal/app/services.go"), "utf8")).includes("@feature:"));

  run(process.execPath, [
    executable,
    "mod-dotnet-uploads",
    "--template",
    "dotnet",
    "--features",
    "uploads,redis",
    "--yes",
    "--no-install",
  ]);
  const netUpDir = join(scratch, "mod-dotnet-uploads");
  const netUpMeta = JSON.parse(await readFile(join(netUpDir, "backend-template.json"), "utf8"));
  assert.deepEqual(netUpMeta.features, ["auth", "redis", "uploads"]);
  assert(!existsSync(join(netUpDir, "src/ModDotnetUploads.Api/Controllers/RolesController.cs")));
  assert(!existsSync(join(netUpDir, "src/ModDotnetUploads.Api/Controllers/NotificationsController.cs")));
  assert(!existsSync(join(netUpDir, "template-features.json")));
  assert(!(await readFile(join(netUpDir, "src/ModDotnetUploads.Api/Program.cs"), "utf8")).includes("@feature:"));
  for (const snapshotPath of [
    "Migrations/BackendDbContextModelSnapshot.cs",
    "MySqlMigrations/MySqlBackendDbContextModelSnapshot.cs",
  ]) {
    const snapshot = await readFile(join(netUpDir, "src/ModDotnetUploads.Infrastructure/Persistence", snapshotPath), "utf8");
    for (const entity of ["Domain.User", "Domain.StoredFile", "Infrastructure.Persistence.CacheGeneration"]) {
      assert(snapshot.includes(`modelBuilder.Entity("ModDotnetUploads.${entity}"`), `${snapshotPath}: missing ${entity}`);
    }
    for (const entity of ["ActivityLog", "EmailJob", "Notification", "NotificationCounter", "Permission", "Role", "RolePermission"]) {
      assert(!snapshot.includes(`ModDotnetUploads.Domain.${entity}"`), `${snapshotPath}: retained disabled ${entity}`);
    }
    assert(!snapshot.includes('"RoleId"'), `${snapshotPath}: retained disabled role column`);
  }

  run(process.execPath, [
    executable,
    "mod-laravel-audit",
    "--template",
    "laravel",
    "--features",
    "auth,audit",
    "--yes",
    "--no-install",
  ]);
  const phpAuditDir = join(scratch, "mod-laravel-audit");
  const phpAuditMeta = JSON.parse(await readFile(join(phpAuditDir, "backend-template.json"), "utf8"));
  assert.deepEqual(phpAuditMeta.features, ["auth", "audit"]);
  assert(existsSync(join(phpAuditDir, "app/Modules/Auth/Services/AuthService.php")));
  assert(existsSync(join(phpAuditDir, "app/Support/Audit/Audit.php")));
  assert(!existsSync(join(phpAuditDir, "app/Modules/Roles")));
  assert(!existsSync(join(phpAuditDir, "app/Modules/Uploads")));
  assert(!existsSync(join(phpAuditDir, "template-features.json")));
  assert(!(await readFile(join(phpAuditDir, "routes/web.php"), "utf8")).includes("@feature:"));

  run(process.execPath, [
    executable,
    "mod-spring-notif",
    "--template",
    "springboot",
    "--features",
    "notifications",
    "--java-package",
    "org.acme.notif",
    "--yes",
    "--no-install",
  ]);
  const sbNotifDir = join(scratch, "mod-spring-notif");
  const sbNotifMeta = JSON.parse(await readFile(join(sbNotifDir, "backend-template.json"), "utf8"));
  assert.deepEqual(sbNotifMeta.features, ["auth", "notifications"]);
  assert(existsSync(join(sbNotifDir, "src/main/java/org/acme/notif/notifications/NotificationService.java")));
  assert(!existsSync(join(sbNotifDir, "src/main/java/org/acme/notif/roles")));
  assert(!existsSync(join(sbNotifDir, "src/main/java/org/acme/notif/uploads")));
  assert(!existsSync(join(sbNotifDir, "src/main/java/org/acme/notif/platform/mail")));
  assert(!existsSync(join(sbNotifDir, "template-features.json")));
  assert(
    !(await readFile(join(sbNotifDir, "src/main/java/org/acme/notif/platform/endpoint/EndpointRegistry.java"), "utf8")).includes(
      "@feature:",
    ),
  );
  for (const row of plan) {
    const { backend: id, database, profile, flags } = row;
    if (profile === "full") continue;
    const { retained, removed } = frameworks[id].guideCase;
    const name = `guide-${id}-${database}-${profile}`;
    run(process.execPath, [executable, name, "--template", id, "--database", database, ...flags, "--yes", "--no-install"]);
    const map = await verifyAgentGuides(join(scratch, name), id);
    assert(!map.includes(removed), `${name}: disabled feature is still documented`);
    assert.equal(map.includes(retained), profile === "limited", `${name}: selected feature guidance is incorrect`);
    record(row, JSON.parse(await readFile(join(scratch, name, "backend-template.json"), "utf8")));
  }
  assert.equal(verified.size, plan.length);
  console.log("Guidebook, AGENTS.md and CLAUDE.md passed for " + verified.size + " scaffolds");
  if (process.env.RECORD_QUALITY === "true") {
    assert(pack && process.env.GITHUB_SHA && process.env.GITHUB_STEP_SUMMARY);
    const { version } = JSON.parse(await readFile(join(installed, "package.json"), "utf8"));
    const integrity = digest(await readFile(tarball));
    const report = { version, commit: process.env.GITHUB_SHA, integrity, attempt: process.env.GITHUB_RUN_ATTEMPT,
      sources: installedSources(catalog),
      experimentalCases: experimentalCases.map(row => ({ ...row, scaffold: "PASS", runtime: "NOT_RUN" })),
      cases: plan.map(row => ({ ...row, scaffold: "PASS", runtime: "NOT_RUN" })) };
    await writeFile(join(root, "quality.json"), JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
    await copyFile(tarball, join(root, pack.filename));
    await appendFile(process.env.GITHUB_STEP_SUMMARY, [
      "## Generated projects", "", report.commit, "", integrity, "",
      "| Backend | Database | Profile | Scaffold and guides | Runtime in this job |",
      "| --- | --- | --- | --- | --- |",
      ...[...report.cases, ...report.experimentalCases].map(row => `| ${row.backend} | ${row.database} | ${row.profile} | PASS | NOT_RUN |`), "",
    ].join("\n"));
  }
  console.log("Dynamic composable feature pruning E2E checks passed across all " + frameworkIds.length + " templates");
  if (keep) console.log(`Consumer fixture: ${scratch}`);
} finally {
  if (!keep) {
    if (!resolve(scratch).startsWith(resolve(tmpdir()) + sep))
      throw new Error("Invalid test cleanup path");
    await rm(scratch, { recursive: true, force: true });
  }
}
