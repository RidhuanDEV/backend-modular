import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, readFile, readdir, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";

const accessKey = "private-test-value";
const dbHost = "private.invalid";

function assertRedacted(text) {
  for (const value of [accessKey, dbHost]) assert(!text.includes(value), "Connection setting leaked");
}

export async function verifyPlanning({ scratch, executable, catalog, run }) {
  assertRedacted("/private/var/folders/consumer");
  for (const value of [accessKey, dbHost]) {
    assert.throws(() => assertRedacted(JSON.stringify({ value })), /Connection setting leaked/);
  }
  const cli = (flags, exit = 0) => run(process.execPath, [executable, ...flags], scratch, exit);
  const read = name => readFile(join(scratch, name), "utf8");
  for (const { id } of [...catalog.frameworks, ...catalog.experimental]) {
    const pilot = id === "rust";
    const extra = pilot ? ["--experimental"] : [];
    const source = "plan-" + id;
    const copy = "copy-" + id;
    const config = join(source, "ridhuan.config.json");
    const flags = [source, ...extra, "-t", id, "--database=mysql", "--save-config", "--yes"];
    if (!pilot) flags.push("--features", "email-worker", "--deployment", "api-worker",
      "--s3-access-key", accessKey, "--db-host", dbHost);
    const before = await readdir(scratch);
    const output = cli([...flags, "--dry-run"]);
    assertRedacted(output);
    const plan = JSON.parse(output);
    assert.deepEqual(plan.conflicts, []);
    assert.equal(plan.install, true);
    assert.deepEqual(await readdir(scratch), before);
    cli([...flags, "--no-install"]);
    const saved = await read(config);
    assertRedacted(saved);
    assert.deepEqual(JSON.parse(saved), plan.options);
    const replay = JSON.parse(cli([copy, ...extra, "--config", config, "--dry-run"]));
    assert.deepEqual(replay.options, plan.options);
    assert(!existsSync(join(scratch, copy)));
    const original = await read(source + "/README.md");
    await writeFile(join(scratch, source, "README.md"), original + "local-edit");
    const env = pilot ? undefined : await read(source + "/.env");
    cli([source, ...extra, "--regenerate", source], 1);
    const regenerate = [copy, ...extra, "--regenerate", source];
    assert.equal(JSON.parse(cli([...regenerate, "--dry-run"])).install, false);
    cli(regenerate);
    assert.equal(await read(copy + "/ridhuan.config.json"), saved);
    assert(!(await read(copy + "/README.md")).includes("local-edit"));
    assert.equal(await read(source + "/README.md"), original + "local-edit");
    if (!pilot) assert.equal(await read(source + "/.env"), env);
    cli(regenerate, 1);
    assert(JSON.parse(cli([...regenerate, "--dry-run"], 1)).conflicts.length);
  }
  const custom = "portable.json";
  await writeFile(join(scratch, custom), JSON.stringify({
    schemaVersion: 1, template: "nestjs", port: 3100, database: "mysql",
    deployment: "api-worker", features: ["email-worker"],
  }));
  const args = ["from-config", "--config", custom, "--no-install"];
  const preview = JSON.parse(cli([...args, "--dry-run"]));
  assert.equal(preview.install, false);
  assert.deepEqual(preview.options.features, ["auth", "notifications", "email-worker"]);
  cli(args);
  assert.deepEqual(JSON.parse(await read("from-config/ridhuan.config.json")), preview.options);
  assert.match(await read("from-config/.env"), /^APP_PORT=3100$/m);
  assert(!existsSync(join(scratch, "from-config/node_modules")));
  const invalid = "invalid-plan.json";
  for (const data of [{ schemaVersion: 2 }, { password: "hidden" }, { template: "constructor" },
    { database: "__proto__" }, { database: "mysql\n" }, { features: ["unknown"] }, { port: 65536 }, { features: [], preset: "full" }]) {
    await writeFile(join(scratch, invalid), JSON.stringify({ schemaVersion: 1, template: "nestjs", ...data }));
    cli(["bad-plan", "--config", invalid, "--no-install"], 1);
  }
  const config = "plan-nestjs/ridhuan.config.json";
  for (const args of [["--config", config, "--database", "mysql"], ["--regenerate", "../outside"],
    ["--config", config, "--regenerate", "plan-nestjs"], ["--config", config, "--config", config],
    ["--dry-run", "-t", "go", "--template", "nest"]]) cli(["bad-plan", ...args], 1);
  assert(!existsSync(join(scratch, "bad-plan")));
  await mkdir(join(scratch, "empty-plan"));
  await symlink(join(scratch, "empty-plan"), join(scratch, "alias-plan"), process.platform === "win32" ? "junction" : "dir");
  for (const target of ["empty-plan", "alias-plan", invalid]) cli([target, "--regenerate", "plan-nestjs"], 1);
  assert.deepEqual(await readdir(join(scratch, "empty-plan")), []);
  if (process.platform !== "win32") {
    await symlink(join(scratch, custom), join(scratch, "linked-config"));
    cli(["bad-plan", "--config", "linked-config", "--no-install"], 1);
    await symlink(join(scratch, "absent"), join(scratch, "broken-plan"));
    const broken = JSON.parse(cli(["broken-plan", "--dry-run"], 1));
    assert.deepEqual(broken.conflicts, ["symlink or junction"]);
    cli(["broken-plan", "--yes", "--no-install"], 1);
    assert(!existsSync(join(scratch, "absent")));
  }
  console.log("Planning, config replay, sibling regeneration and conflict checks passed");
}
