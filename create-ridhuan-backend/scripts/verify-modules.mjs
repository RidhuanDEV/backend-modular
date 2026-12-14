import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, readFile, readdir, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";

const native = new Map([
  ["express-typescript", "npm run make:crud -- payment-history"],
  ["nestjs", "npm run generate:feature -- payment-histories"],
  ["laravel", "php artisan make:backend-module PaymentHistory"],
  ["fastapi", "uv run --locked backend generate-module payment_history"],
  ["springboot", "java -jar target/app.jar --app.mode=generate-module --module.name=PaymentHistory"],
]);

export async function verifyModules({ scratch, executable, catalog, run }) {
  const invoke = (root, args, status = 0) => run(process.execPath, [executable, ...args], root, status);
  const legacy = JSON.parse(invoke(scratch, ["module", "-t", "nestjs", "--yes", "--dry-run"]));
  assert.deepEqual(legacy.conflicts, []);
  for (const { id } of [...catalog.frameworks, ...catalog.experimental]) {
    for (const preset of ["minimal", "full"]) {
      const folder = "guide-" + id + "-" + preset;
      const root = join(scratch, folder);
      const database = preset === "minimal" ? "mysql" : "postgresql";
      invoke(scratch, [folder, "-t", id, ...(id === "rust" ? ["--experimental"] : []),
        "--database", database, "--preset", preset, "--yes", "--no-install"]);
      const add = (args, status) => invoke(root, ["module", "add", ...args], status);
      const preview = name => JSON.parse(add([name, "--dry-run"]));
      const docs = join(root, "docs");
      const before = await readdir(docs);
      const plan = preview("PaymentHistory");
      assert.equal(plan.template, id);
      if (id === "rust") {
        for (const script of ["scripts/smoke.py", "scripts/modules.py"]) {
          assert(plan.review.includes(script));
          await readFile(join(root, script));
        }
      }
      assert.equal(plan.databaseProvider, database);
      assert.equal(plan.output, "docs/module-PaymentHistory.md");
      assert.equal(plan.commands.at(-1), preset === "full" ? native.get(id) : undefined);
      if (preset === "full" && native.has(id)) {
        const delegate = JSON.parse(add(["PaymentHistory", "--native", "--dry-run"]));
        assert.deepEqual(delegate.commands, plan.commands);
        assert.equal(delegate.output, null);
        assert.equal(delegate.native, true);
      } else {
        add(["PaymentHistory", "--native"], 1);
      }
      if (id === "fastapi") {
        preview("A" + "b".repeat(39));
        add(["A" + "b".repeat(38) + "Z", "--dry-run"], 1);
      }
      if (id === "springboot" || id === "laravel") {
        add(["Class", "--dry-run"], 1);
        preview("Classroom");
      }
      if (id === "springboot" && preset === "full") {
        const path = join(root, "contracts/endpoints.json");
        const data = JSON.parse(await readFile(path, "utf8"));
        data.operations.push({ module: "alreadyregistered" });
        await writeFile(path, JSON.stringify(data));
        add(["AlreadyRegistered", "--dry-run"], 1);
      }
      assert(existsSync(join(root, plan.guide)));
      assert(existsSync(join(root, "AGENTS.md")));
      assert.deepEqual(await readdir(docs), before);
      if (id === "nestjs" && preset === "full") {
        assert.equal(preview("APIKey").source, "src/modules/api-keys");
        assert.equal(preview("Tax").source, "src/modules/taxes");
        assert.equal(preview("UserProfile").source, "src/modules/user-profiles");
        await mkdir(join(root, "src/modules/invoices"));
        add(["Invoice", "--dry-run"], 1);
      }
      add(["PaymentHistory"]);
      const file = join(root, plan.output);
      const text = await readFile(file, "utf8");
      assert(text.includes(plan.review));
      assert(text.includes(plan.safety));
      for (const command of plan.commands) assert(text.includes(command));
      await writeFile(file, "local edits");
      add(["PaymentHistory"], 1);
      add(["Paymenthistory"], 1);
      assert.equal(await readFile(file, "utf8"), "local edits");
      console.log("PASS module", id, preset, database);
    }
  }
  const root = join(scratch, "guide-laravel-minimal");
  for (const name of ["../Outside", "a", "bad-name", "X/Y", "X\\Y", "A".repeat(49), "Nul", "COM1", "Test;exit", "--help"]) {
    invoke(root, ["module", "add", name], 1);
  }
  invoke(root, ["module", "add", "Safe", "--force"], 1);
  assert.equal(JSON.parse(invoke(root, ["module", "add", "Console", "--dry-run"])).name, "Console");
  const bad = join(scratch, "module-bad");
  await mkdir(bad);
  const file = join(bad, "backend-template.json");
  const meta = JSON.parse(await readFile(join(root, "backend-template.json"), "utf8"));
  await mkdir(join(bad, "docs"));
  await writeFile(join(bad, "docs/GUIDEBOOK.md"), "# Guide");
  await writeFile(file, JSON.stringify(meta));
  invoke(bad, ["module", "add", "Safe", "--dry-run"]);
  for (const changes of [{ template: "__proto__" }, { features: ["unknown"] }, { databaseProvider: "sqlite" }, { schemaVersion: 2 }]) {
    await writeFile(file, JSON.stringify({ ...meta, ...changes }));
    invoke(bad, ["module", "add", "Safe"], 1);
  }
  const linked = join(scratch, "module-linked");
  await mkdir(linked);
  await writeFile(join(linked, "backend-template.json"), JSON.stringify(meta));
  await symlink(join(root, "docs"), join(linked, "docs"), "junction");
  invoke(linked, ["module", "add", "Safe"], 1);
  assert(!existsSync(join(root, "docs/module-Safe.md")));
  console.log("PASS invalid names, conflicts, metadata, symlink and legacy project name");
}
