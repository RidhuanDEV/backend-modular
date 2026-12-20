import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { install } from "../dist/process.js";

/** Runs a script that fails the first `failures` times, and counts the runs. */
function attempt(failures) {
  const folder = mkdtempSync(join(tmpdir(), "ridhuan-install-"));
  const count = join(folder, "count");
  writeFileSync(count, "0");
  const script = `const fs = require("node:fs"); const runs = Number(fs.readFileSync(process.env.COUNT)) + 1;
    fs.writeFileSync(process.env.COUNT, String(runs)); process.exit(runs > ${failures} ? 0 : 7);`;
  const problem = install(process.execPath, ["-e", script], folder, { COUNT: count });
  return { problem, runs: Number(readFileSync(count, "utf8")) };
}

test("a working installer runs once", () => assert.deepEqual(attempt(0), { problem: undefined, runs: 1 }));
test("one interrupted installation is repeated", () => assert.deepEqual(attempt(1), { problem: undefined, runs: 2 }));
test("a real failure stops after the second try and names the exit code", () =>
  assert.deepEqual(attempt(9), { problem: "exit code 7", runs: 2 }));
test("a missing tool is reported at once", () =>
  assert.match(install("ridhuan-missing-tool", [], tmpdir()), /ENOENT/));
