import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import test from "node:test";
import { checkDatabases, checkGoScratch, checkRust, resolveNpm, runChecks } from "./preflight-runtime.mjs";

const root = realpathSync(import.meta.dirname);
const file = () => ({ isFile: () => true, size: 1 });

test("keep Go linker outputs on the run filesystem", () => {
  checkGoScratch(root, root);
  assert.throws(() => checkGoScratch(root, root + "/.."), /GOTMPDIR/);
  assert.throws(() => checkGoScratch(root, "."), /absolute/);
});

test("require the server, initialization tools and clients before starting fixtures", () => {
  const commands = [];
  checkDatabases(root, (name, path, args) => {
    assert(path.startsWith(root));
    assert.deepEqual(args, ["--version"]);
    commands.push(name.split("/").at(-1));
  }, file);
  assert.deepEqual(commands, ["postgres", "initdb", "psql", "mysqld", "mysql", "redis-server", "redis-cli"]);
});

test("stop on missing database binaries and empty support files", () => {
  assert.throws(() => checkDatabases(root, () => {}, () => ({ ...file(), size: 0 })), /support file/);
  assert.throws(() => checkDatabases(root, name => {
    if (name === "bin/mysql") throw new Error("missing client");
  }, file), /missing client/);
});

test("refuse an unknown lane, a relative database path or a missing npm selection", () => {
  assert.throws(() => runChecks("unknown", root, root), /Select stable or rust/);
  assert.throws(() => checkDatabases("."), /database tools directory/);
  assert.throws(() => resolveNpm(undefined, root), /npm_execpath/);
});

const tools = {
  rustc: "rustc 1.100.1 (build)", "cargo fmt": "rustfmt", "cargo clippy": "clippy",
  python3: "Python 3", Compose: "2.24.4",
};

test("probe the Cargo subcommands used by the Rust matrix", () => {
  const commands = [];
  assert.equal(checkRust("1.100", (name, executable, args) => {
    commands.push([executable, ...args].join(" "));
    return tools[name];
  }), "1.100.1");
  assert.deepEqual(commands, ["rustc --version", "cargo fmt --version", "cargo clippy --version",
    "python3 --version", "docker compose version --short"]);
});

for (const [tool, output] of [["rustc", "rustc 1.99.0"], ["rustc", "unknown"],
  ["Compose", "v2.24.3"], ["Compose", ""], ["cargo fmt", null], ["cargo clippy", null]]) {
  test("reject unavailable or incompatible " + tool + " " + output, () => {
    assert.throws(() => checkRust("1.100", name => {
      if (name !== tool) return tools[name];
      if (output === null) throw new Error("missing tool");
      return output;
    }));
  });
}
