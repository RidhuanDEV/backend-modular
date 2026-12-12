import assert from "node:assert/strict";
import test from "node:test";
import { defaultFramework, frameworks, frameworkIds } from "../src/frameworks.mjs";
import { ciMatrices, validateCatalog, validateFeaturePaths } from "./framework-catalog.mjs";

// Freeze the public 1.8.7 contract independently of the registry under test.
const legacy = {
  "express-typescript": [3000, "express", "ts"],
  nestjs: [3000, "nest"],
  golang: [8080, "go"],
  dotnet: [5080, "net", "csharp"],
  fastapi: [8000, "python", "py"],
  springboot: [8080, "spring", "java"],
  laravel: [8000, "php"],
};

test("1.8.7 defaults, prompt order, aliases and providers", () => {
  validateCatalog(frameworks);
  assert.equal(defaultFramework, "express-typescript");
  assert.deepEqual(frameworkIds.filter(id => Object.hasOwn(legacy, id)), Object.keys(legacy));
  assert.deepEqual(Object.keys(frameworks).filter(id => Object.hasOwn(legacy, id)),
    ["springboot", "laravel", "express-typescript", "nestjs", "golang", "dotnet", "fastapi"]);
  for (const [id, [port, ...aliases]] of Object.entries(legacy)) {
    assert.equal(frameworks[id].defaultPort, port);
    assert.deepEqual(frameworks[id].aliases, aliases);
    assert.deepEqual(frameworks[id].providers, ["postgresql", "mysql"]);
  }
});

test("full and focused workflows retain the existing database and OS coverage", () => {
  const { consumer, compose } = ciMatrices(frameworks);
  const dbRows = Object.keys(legacy).flatMap(template =>
    ["postgresql", "mysql"].map(database => ({ template, database })));
  const prior = row => Object.hasOwn(legacy, row.template);
  assert.deepEqual(compose.include.filter(prior), dbRows);
  assert.deepEqual(consumer.include.filter(prior),
    ["ubuntu-latest", "windows-latest"].flatMap(os => dbRows.map(row => ({ os, ...row }))));
  for (const [stage, template] of Object.entries({ spring: "springboot", laravel: "laravel", nestjs: "nestjs" })) {
    assert.deepEqual(ciMatrices(frameworks, stage + "-compose").compose.include,
      dbRows.filter(row => row.template === template));
  }
  assert.deepEqual(Object.values(frameworks).filter(item => item.macos && prior({template: item.id}))
    .map(item => item.id), ["springboot", "laravel", "fastapi"]);
  assert.throws(() => ciMatrices(frameworks, "missing-compose"), /empty Compose/);
});

test("an additional framework contributes only supported provider combinations", () => {
  const example = { ...frameworks.golang, id: "sample", aliases: [], order: 100,
    source: "sample-source", providers: ["postgresql"] };
  const plan = ciMatrices({ ...frameworks, sample: example });
  assert.deepEqual(plan.compose.include.filter(row => row.template === "sample"),
    [{ template: "sample", database: "postgresql" }]);
  assert.equal(plan.consumer.include.filter(row => row.template === "sample").length, 2);
});

test("reject collisions, unsafe paths, missing guides and empty provider matrices", () => {
  assert.throws(() => validateCatalog({}), /default framework/);
  for (const patch of [{ id: "golang" }, { aliases: ["go"] }, { aliases: ["bad/name"] },
    { source: "../other" }, { source: "NESTJS" }, { providers: [] }, { providers: ["sqlite"] },
    { providers: ["mysql", "mysql"] }, { order: 0 }, { guides: [] }, { guides: ["AGENTS.md", "CLAUDE.md"] },
    ...["../file", "/root", "C:\\temp", "a//b"].map(path => ({paths: [...frameworks.laravel.paths, path]}))]) {
    assert.throws(() => validateCatalog({ ...frameworks, laravel: { ...frameworks.laravel, ...patch } }));
  }
});

test("shared feature files are valid but migrations have one owner", () => {
  const paths = ["src/a/file", "db/one.sql"];
  const check = features => validateFeaturePaths(frameworks.golang, features, paths);
  const auth = { files: ["src/a/**"], migrations: { mysql: ["db/one.sql"] } };
  check({ auth, audit: { files: ["src/a/file"] } });
  assert.throws(() => check({ auth, audit: auth }), /duplicate migration/);
  assert.throws(() => check({ auth: { files: ["src/absent/**"] } }), /missing or unsafe/);
  assert.throws(() => check({ auth: { files: [], migrations: { sqlite: [] } } }), /unsupported migration/);
});

test("partial manifests filter presets and reject unsupported or cyclic dependencies", async () => {
  const { featureCapabilities, resolveFeatures } = await import("../dist/features.js");
  const manifest = { schemaVersion: 1, features: { auth: { requires: [] } } };
  assert.deepEqual(featureCapabilities(manifest), { features: ["auth"], presets: ["minimal"] });
  assert.deepEqual(resolveFeatures(["auth"], manifest).features, ["auth"]);
  assert.throws(() => resolveFeatures(["redis"], manifest), /Unsupported feature/);
  manifest.features.rbac = { requires: ["auth"] };
  assert.deepEqual(featureCapabilities(manifest).presets, ["minimal", "auth-rbac"]);
  assert.deepEqual(resolveFeatures(["rbac"], manifest).autoAdded, ["auth"]);
  manifest.features.auth.requires = ["rbac"];
  assert.throws(() => resolveFeatures(["auth"], manifest), /Circular feature dependency/);
  delete manifest.features.auth;
  assert.throws(() => resolveFeatures(["rbac"], manifest), /Unsupported feature/);
});
