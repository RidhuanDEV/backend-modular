import { checkDestination } from "./snapshot-destination.mjs";
import { frameworks, dedicatedFrameworks } from "../src/frameworks.mjs";
import { frontends } from "../src/frontends.mjs";
import { validateCatalog, validateFeaturePaths } from "./framework-catalog.mjs";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, readdir, realpath, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve, join, sep } from "node:path";

const root = resolve(import.meta.dirname, "..");
const destination = join(root, "templates");
const allowedDirty = process.argv.includes("--allow-dirty");
const only = process.argv.includes("--only")
  ? process.argv[process.argv.indexOf("--only") + 1]
  : undefined;
validateCatalog(frameworks);
for (const id of [...Object.keys(dedicatedFrameworks), ...Object.keys(frontends)]) {
  if (Object.hasOwn(frameworks, id)) throw new Error(id + ": duplicate framework ID");
}
const providers = ["postgresql", "mysql"];
const descriptors = {
  ...frameworks,
  ...dedicatedFrameworks,
  ...Object.fromEntries(Object.values(frontends).map(entry => [entry.id, { ...entry, providers, identity: entry.source }])),
};
const outputName = file => file.replace(/(^|\/)\.(gitignore|gitattributes)$/, "$1$2.template");

if (only && !Object.hasOwn(descriptors, only))
  throw new Error("Unknown template selection");
const git = (source, ...args) =>
  execFileSync("git", ["-C", source, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
const unsafe =
  /(^|\/)(?:node_modules|vendor|target|\.m2|\.git|bin|obj|dist|coverage|\.legacy|__pycache__|\.venv|\.pytest_cache|\.ruff_cache)(\/|$)|(?:^|\/)\.env(?!\.(?:mysql\.)?example$)(?:\.|$)|^uploads(\/|$)|\.(?:tgz|jks|p12|pfx|pem|key|dump|bak|sql\.gz)$|\.log$|\.py[co]$|(?:^|\/)\.tmp-/;

/** Frontends become submodules at release. Until then only a development snapshot may omit the address. */
function repositoryOf(descriptor, id) {
  try {
    return git(root, "config", "--file", "../.gitmodules", "--get", `submodule.${descriptor.source}.url`);
  } catch {
    if (allowedDirty && Object.hasOwn(frontends, id)) return "unpublished";
    throw new Error(`${id}: add ${descriptor.source} to .gitmodules before release`);
  }
}

for (const [id, descriptor] of Object.entries(descriptors)) {
  if (only && only !== id) continue;
  const source = resolve(root, "..", descriptor.source);
  if (await realpath(source) !== source) throw new Error(id + ": linked source directory");
  const dirty = git(source, "status", "--porcelain").length > 0;
  let commit = null;
  try {
    commit = git(source, "rev-parse", "--verify", "HEAD");
  } catch {
    if (!allowedDirty)
      throw new Error(
        `${id}: source has no committed revision. Complete source review before release.`,
      );
  }
  if (dirty && !allowedDirty)
    throw new Error(
      `${id}: source has uncommitted changes. Commit tested source before release; --allow-dirty is for local verification only.`,
    );
  const deleted = allowedDirty
    ? new Set(
        git(source, "ls-files", "-z", "--deleted")
          .split("\0")
          .filter(Boolean),
      )
    : new Set();
  const tracked = new Set(
    git(
      source,
      "ls-files",
      "-z",
      "--cached",
      ...(allowedDirty ? ["--others", "--exclude-standard"] : []),
    )
      .split("\0")
      .filter((file) => Boolean(file) && !deleted.has(file)),
  );
  const target = join(destination, id);
  if (!resolve(target).startsWith(resolve(destination) + sep))
    throw new Error("Invalid snapshot path");
  const selected = new Set();
  for (const path of [...descriptor.paths, ...descriptor.guides]) {
    const matching = [...tracked].filter(
      (file) => file === path || file.startsWith(path + "/"),
    );
    if (!matching.length)
      throw new Error(`${id}: required snapshot path absent: ${path}`);
    for (const file of matching) if (!unsafe.test(file)) selected.add(file);
  }
  await mkdir(destination, { recursive: true });
  if (await realpath(destination) !== destination) throw new Error("Linked template root");
  await mkdir(target, { recursive: true });
  const outputs = new Set([...selected].map(outputName));
  if (outputs.size !== selected.size || outputs.has("template-manifest.json"))
    throw new Error(id + ": duplicate snapshot output");
  await checkDestination(target, new Set([...outputs, "template-manifest.json"]));
  for (const file of [...selected].sort()) {
    // A live nested .gitattributes would re-encode snapshot files on checkout and break their LF checksums.
    const output = outputName(file);
    const input = join(source, file);
    if (await realpath(input) !== input) throw new Error(id + ": linked snapshot input " + file);
    await mkdir(join(target, output, ".."), { recursive: true });
    const bytes = await readFile(input);
    let normalized = bytes;
    if (!bytes.includes(0)) {
      try {
        const decoded = new TextDecoder("utf-8", {
          fatal: true,
          ignoreBOM: true,
        }).decode(bytes);
        normalized = Buffer.from(decoded.replaceAll("\r\n", "\n"));
      } catch {
        /* Binary template assets keep their exact bytes. */
      }
    }
    const path = join(target, output);
    const previous = await readFile(path).catch(error => {
      if (error.code !== "ENOENT") throw error;
    });
    if (!previous?.equals(normalized)) await writeFile(path, normalized);
    if (!bytes.includes(0)) {
      const text = normalized.toString("utf8");
      if (text.includes("@feature:")) {
        const stack = [];
        const lines = text.split("\n");
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];
          const start = /^\s*(?:\/\/|#|--|\/\*|<!--)\s*@feature:([A-Za-z0-9_!&|\s-]+):start(?:\s*(?:\*\/|-->))?\s*$/.exec(line);
          if (start) { stack.push({ expr: start[1].trim(), inElse: false }); continue; }
          const el = /^\s*(?:\/\/|#|--|\/\*|<!--)\s*@feature:([A-Za-z0-9_!&|\s-]+):else(?:\s*(?:\*\/|-->))?\s*$/.exec(line);
          if (el) {
            const top = stack[stack.length - 1];
            if (!top || top.expr !== el[1].trim() || top.inElse)
              throw new Error(`${id}: mismatched @feature:${el[1].trim()}:else in ${file}:${i + 1}`);
            top.inElse = true;
            continue;
          }
          const end = /^\s*(?:\/\/|#|--|\/\*|<!--)\s*@feature:([A-Za-z0-9_!&|\s-]+):end(?:\s*(?:\*\/|-->))?\s*$/.exec(line);
          if (end) {
            const top = stack.pop();
            if (!top || top.expr !== end[1].trim())
              throw new Error(`${id}: mismatched @feature:${end[1].trim()}:end in ${file}:${i + 1}`);
          }
        }
        if (stack.length > 0)
          throw new Error(`${id}: unclosed @feature:${stack[stack.length - 1].expr}:start in ${file}`);
      }
    }
  }
  {
    const manifestJson = JSON.parse(await readFile(join(target, "template-features.json"), "utf8"));
    if (manifestJson.schemaVersion !== 1 || !manifestJson.features || typeof manifestJson.features !== "object") {
      throw new Error(`${id}: invalid template-features.json schema`);
    }
    validateFeaturePaths(descriptor, manifestJson.features, [...selected]);
  }
  // Compose bind-mounts missing host files as empty directories, which breaks container
  // startup at runtime; fail here instead when a referenced script is not in the snapshot.
  for (const file of selected) {
    if (!/(^|\/)(docker-)?compose[^/]*\.ya?ml$/.test(file)) continue;
    const text = await readFile(join(source, file), "utf8");
    for (const [, reference] of text.matchAll(/\.\/(scripts\/[A-Za-z0-9._-]+)/g))
      if (!selected.has(reference))
        throw new Error(`${id}: ${file} mounts ${reference}, which is not in the snapshot`);
  }
  let requirements;
  let identity = descriptor.identity;
  if (id === "rust") {
    const cargo = await readFile(join(target, "Cargo.toml"), "utf8");
    const rust = /^rust-version = "([^"]+)"$/m.exec(cargo)?.[1];
    if (!rust) throw new Error("Missing Rust toolchain requirement");
    requirements = { rust };
  } else if (id === "golang") {
    const module = await readFile(join(target, "go.mod"), "utf8");
    identity = /^module (.+)$/m.exec(module)?.[1];
    requirements = { go: /^go (.+)$/m.exec(module)?.[1] };
  } else if (id === "dotnet") {
    requirements = {
      dotnet: JSON.parse(await readFile(join(target, "global.json"), "utf8"))
        .sdk.version,
    };
    const solution = await readFile(
      join(target, "ModularBackend.slnx"),
      "utf8",
    );
    for (const [, project] of solution.matchAll(/<Project Path="([^"]+)"/g))
      await readFile(join(target, project));
  } else if (id === "springboot") {
    const pom = await readFile(join(target, "pom.xml"), "utf8");
    const wrapper = await readFile(join(target, ".mvn/wrapper/maven-wrapper.properties"), "utf8");
    requirements = { java: /<java.version>([^<]+)/.exec(pom)?.[1], maven: /apache-maven\/(\d+\.\d+\.\d+)\//.exec(wrapper)?.[1] };
    if (!requirements.java || !requirements.maven || !/^distributionSha256Sum=[a-f0-9]{64}$/m.test(wrapper)) throw new Error("Invalid Spring runtime/wrapper metadata");
  } else if (id === "laravel") {
    requirements = { php: "~8.5.0", composer: ">=2.9.8", phpExtensions: ["ctype", "curl", "dom", "fileinfo", "mbstring", "openssl", "pdo", "tokenizer", "xml"] };
  } else if (id === "fastapi") {
    requirements = {
      python: (await readFile(join(target, ".python-version"), "utf8")).trim(),
      uv: "0.12.21",
    };
  } else {
    const pkg = JSON.parse(
      await readFile(join(target, "package.json"), "utf8"),
    );
    requirements = { node: pkg.engines.node };
    for (const command of Object.values(pkg.scripts))
      for (const [, script] of command.matchAll(
        /(?:node|tsx) (scripts\/[^\s]+|tests\/[^\s]+)/g,
      ))
        await readFile(join(target, script));
  }
  const hashes = {};
  async function hashTree(directory, prefix = "") {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = prefix + entry.name;
      if (path === "template-manifest.json") continue;
      if (entry.isDirectory())
        await hashTree(join(directory, entry.name), path + "/");
      else
        hashes[path] = createHash("sha256")
          .update(await readFile(join(directory, entry.name)))
          .digest("hex");
    }
  }
  await hashTree(target);
  await writeFile(
    join(target, "template-manifest.json"),
    JSON.stringify(
      {
        schemaVersion: 2,
        id,
        databaseProviders: descriptor.providers,
        source: {
          repository: repositoryOf(descriptor, id),
          commit,
          dirty,
        },
        requirements,
        identity,
        files: Object.fromEntries(
          Object.keys(hashes)
            .sort()
            .map((path) => [path, hashes[path]]),
        ),
      },
      null,
      2,
    ) + "\n",
  );
  console.log(
    `${id}: ${Object.keys(hashes).length} verified source files${dirty ? " (development snapshot)" : ""}`,
  );
}
