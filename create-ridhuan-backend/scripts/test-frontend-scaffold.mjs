import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { frontends } from "../dist/frontends.mjs";
import { frameworks } from "../dist/frameworks.mjs";

const cli = resolve(import.meta.dirname, "../dist/bin/index.js");
const cwd = mkdtempSync(join(tmpdir(), "ridhuan-frontend-"));
const run = (...args) => spawnSync(process.execPath, [cli, ...args], { cwd, encoding: "utf8" });
const read = (...path) => readFileSync(join(cwd, ...path), "utf8");
const filesOf = (...path) => readdirSync(join(cwd, ...path), { recursive: true }).map(String);

test("a frontend joins every backend it supports", () => {
  const ids = Object.keys(frontends);
  [...Object.keys(frameworks), "rust"].forEach((template, index) => {
    const frontend = ids[index % ids.length];
    const name = `app-${template}`;
    const result = run(name, "--template", template, "--frontend", frontend, "--preset", "full", "--yes", "--no-install");
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(readdirSync(join(cwd, name)).sort(),
      [".git", ".gitignore", "AGENTS.md", "CLAUDE.md", "README.md", "backend", "compose.yaml", "frontend"]);
    assert(!existsSync(join(cwd, name, "backend", ".git")), "one repository for both folders");
    // Rust answers with a cookie whenever the frontend's X-Requested-With header is present.
    if (template !== "rust")
      assert.match(read(name, "backend", ".env"), /^(REFRESH_TOKEN_TRANSPORT|RefreshCookie__Transport)=cookie$/m);
    assert.match(read(name, "frontend", ".env"), /^BACKEND_URL=http:\/\/127\.0\.0\.1:\d+$/m);
    assert(existsSync(join(cwd, name, "frontend", "src", "features", "notifications")));
    assert(result.stdout.includes(`cd "${name}/backend"`) && result.stdout.includes("cd ../frontend"), result.stdout);
  });
});

test("features that the backend lacks leave no trace in the frontend", () => {
  for (const id of Object.keys(frontends)) {
    const name = `small-${id}`;
    const template = id === "vue" ? "rust" : "nestjs";
    const result = run(name, "--template", template, "--frontend", id, "--preset", "minimal", "--yes", "--no-install");
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Added auth and rbac/);
    const files = filesOf(name, "frontend");
    assert(files.length > 60 && files.every(file => !/notification|recipients|inbox|upload/i.test(file)), id);
    for (const file of files.filter(file => /\.(ts|tsx|vue|md|json)$/.test(file) && !file.includes("package-lock"))) {
      const text = read(name, "frontend", file);
      assert(!text.includes("@feature:"), `${id}/${file} keeps a feature marker`);
      if (/\.(ts|tsx|vue)$/.test(file)) assert(!/notification|upload/i.test(text), `${id}/${file} still uses a removed feature`);
    }
  }
});

test("the choice is validated, previewed and saved", () => {
  assert.notEqual(run("unknown", "--frontend", "svelte", "--yes").status, 0);

  const preview = run("plan", "--template", "golang", "--frontend", "vue", "--dry-run");
  assert.equal(preview.status, 0, preview.stderr);
  const plan = JSON.parse(preview.stdout);
  assert.equal(plan.options.frontend, "vue");
  assert(plan.target.endsWith("plan") && !existsSync(join(cwd, "plan")));

  assert.equal(run("first", "--template", "golang", "--frontend", "vue", "--save-config", "--yes", "--no-install").status, 0);
  const again = run("second", "--regenerate", "first");
  assert.equal(again.status, 0, again.stderr);
  assert(existsSync(join(cwd, "second", "frontend", "src", "App.vue")));

  const plain = run("plain", "--template", "golang", "--frontend", "none", "--yes", "--no-install");
  assert.equal(plain.status, 0, plain.stderr);
  assert(existsSync(join(cwd, "plain", "go.mod")) && !existsSync(join(cwd, "plain", "frontend")));
});
