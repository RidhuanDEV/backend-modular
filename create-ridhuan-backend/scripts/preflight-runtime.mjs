import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { accessSync, constants, mkdtempSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, parse, sep } from "node:path";
import { pathToFileURL } from "node:url";
import semver from "semver";
import { preflight } from "../dist/process.js";
import { frameworkList, experimentalFrameworks } from "../src/frameworks.mjs";

const read = path => JSON.parse(readFileSync(new URL("../" + path, import.meta.url)));

function probe(label, executable, args, env = {}) {
  const result = spawnSync(executable, args, {
    encoding: "utf8", timeout: 90000, shell: false, env: { ...process.env, ...env },
  });
  assert(!result.error && result.status === 0, label + " failed (" +
    (result.error?.code ?? result.signal ?? result.status) + ")");
  return result.stdout.trim();
}

export function checkDatabases(root, run = probe, inspect = statSync) {
  assert(isAbsolute(root) && realpathSync(root) === root && parse(root).root !== root,
    "Expected an absolute, resolved database tools directory");
  const env = { LD_LIBRARY_PATH: join(root, "usr/lib/x86_64-linux-gnu") };
  for (const file of ["postgresql/18/postgres.bki", "mysql/english/errmsg.sys"]) {
    const data = inspect(join(root, "usr/share", file));
    assert(data.isFile() && data.size > 0, "Invalid database support file " + file);
  }
  for (const name of ["lib/postgresql/18/bin/postgres", "lib/postgresql/18/bin/initdb",
    "lib/postgresql/18/bin/psql", "sbin/mysqld", "bin/mysql", "bin/redis-server", "bin/redis-cli"]) {
    run(name, join(root, "usr", name), ["--version"], env);
  }
}

function write(file, text) {
  writeFileSync(file, text, { flag: "wx" });
}

export function resolveNpm(cli, path) {
  assert(cli && isAbsolute(cli) && cli.endsWith("/npm-cli.js"), "Set npm_execpath to npm-cli.js");
  for (const entry of path.split(":")) {
    assert(isAbsolute(entry), "Expected absolute PATH entries");
    const executable = join(entry, "npm");
    try {
      accessSync(executable, constants.X_OK);
    } catch {
      continue;
    }
    assert.equal(realpathSync(executable), realpathSync(cli), "PATH and npm_execpath select different installations");
    return cli;
  }
  throw new Error("Missing executable npm on PATH");
}

function checkNpm() {
  const cli = resolveNpm(process.env.npm_execpath, process.env.PATH);
  const npm = (...args) => probe("npm " + args[0], process.execPath, [cli, ...args, "--offline",
    "--ignore-scripts", "--no-audit", "--no-fund"]);
  const version = npm("--version");
  assert.equal(probe("npm on PATH", "npm", ["--version"]), version, "npm versions differ");
  const gyp = createRequire(realpathSync(cli)).resolve("node-gyp/bin/node-gyp.js");
  probe("node-gyp", process.execPath, [gyp, "--version"]);
  write("package.json", JSON.stringify({ name: "runtime-check", version: "1.0.0", private: true,
    scripts: { probe: "node --version" } }));
  npm("install", "--package-lock-only");
  npm("ci");
  assert.equal(npm("run", "probe", "--silent"), process.version);
  npm("pack", "--dry-run");
  return version;
}

export function checkGoScratch(scratch, directory) {
  assert(isAbsolute(directory), "Use an absolute Go temporary directory");
  const path = realpathSync(directory);
  assert(path === scratch || path.startsWith(scratch + sep),
    "Set GOTMPDIR or TMPDIR inside the run scratch directory before starting Go builds");
  accessSync(path, constants.W_OK | constants.X_OK);
}

function checkGo(scratch) {
  checkGoScratch(scratch, probe("Go temporary directory", "go", ["env", "GOTMPDIR"],
    { GOTOOLCHAIN: "local" }) || tmpdir());
  write("main.go", 'package main\nimport ("fmt"; "unsafe")\nfunc main(){fmt.Print(unsafe.Sizeof(byte(0)))}\n');
  probe("Go compiler and standard library", "go", ["build", "-o", "check-go", "main.go"],
    { GOWORK: "off", GOTOOLCHAIN: "local", GOPROXY: "off" });
  assert.equal(probe("Go executable", "./check-go", []), "1");
}

function checkDotnet(version) {
  const major = semver.major(version);
  write("global.json", JSON.stringify({ sdk: { version, rollForward: "disable" } }));
  write("NuGet.Config", "<configuration><packageSources><clear/></packageSources></configuration>");
  write("Probe.csproj", '<Project Sdk="Microsoft.NET.Sdk.Web"><PropertyGroup><TargetFramework>net' +
    major + '.0</TargetFramework></PropertyGroup></Project>');
  write("Program.cs", 'System.Console.Write(typeof(Microsoft.AspNetCore.Builder.WebApplication).Name);');
  probe(".NET build", "dotnet", ["build", "Probe.csproj", "--disable-build-servers",
    "-p:RestoreConfigFile=" + join(process.cwd(), "NuGet.Config")]);
  assert.equal(probe("ASP.NET shared runtime", "dotnet",
    ["bin/Debug/net" + major + ".0/Probe.dll"]), "WebApplication");
}

export function checkRust(minimum, run = probe) {
  const version = semver.parse(run("rustc", "rustc", ["--version"]).split(" ")[1]);
  assert(version && semver.satisfies(version, ">=" + minimum), "Unsupported rustc");
  for (const tool of ["fmt", "clippy"]) run("cargo " + tool, "cargo", [tool, "--version"]);
  run("python3", "python3", ["--version"]);
  const compose = semver.coerce(run("Compose", "docker", ["compose", "version", "--short"]));
  assert(compose && semver.gte(compose, "2.24.4"), "Unsupported Compose version");
  return version.version;
}

export function runChecks(lane, db, scratch) {
  assert(["stable", "rust"].includes(lane), "Select stable or rust");
  assert(isAbsolute(scratch) && realpathSync(scratch) === scratch && parse(scratch).root !== scratch,
    "Expected an existing, absolute, resolved scratch directory");
  checkDatabases(db);
  const cwd = process.cwd();
  const folder = mkdtempSync(join(scratch, "runtime-check-"));
  const frameworks = lane === "stable" ? frameworkList : Object.values(experimentalFrameworks);
  const results = [];
  try {
    process.chdir(folder);
    const npm = checkNpm();
    for (const { id, providers } of frameworks) {
      const manifest = read("templates/" + id + "/template-manifest.json");
      assert.equal(manifest.id, id);
      const requirements = manifest.requirements;
      if (id === "rust") {
        checkRust(requirements.rust);
        write("main.rs", 'fn main() { print!("ok"); }');
        probe("Rust linker", "rustc", ["main.rs", "-o", "check-rust"]);
        assert.equal(probe("Rust executable", "./check-rust", []), "ok");
      } else {
        for (const databaseProvider of providers) {
          preflight({ templateId: id, databaseProvider, mode: "manual" }, manifest);
        }
        if (id === "golang") checkGo(scratch);
        if (id === "dotnet") checkDotnet(requirements.dotnet);
      }
      results.push({ id, providers });
    }
    return { schemaVersion: 1, lane, node: process.versions.node, npm, frameworks: results, status: "PASS" };
  } finally {
    process.chdir(cwd);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  assert.equal(process.argv.length, 5, "Expected lane, database tools and scratch directory");
  console.log(JSON.stringify(runChecks(...process.argv.slice(2)), null, 2));
}
