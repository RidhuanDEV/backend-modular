import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdir, readFile, readdir, realpath } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { frameworks } from "../src/frameworks.mjs";
import { pruneComposeYaml } from "../dist/scaffold/prune.js";
import { separateWorker } from "../dist/deployment.js";

async function verifyObserver(project, scratch) {
  const { observer, observations, send } = await import(pathToFileURL(join(project, "deployment/observer.mjs")));
  const inbox = join(await realpath(scratch), "test-inbox");
  await mkdir(inbox);
  const key = randomBytes(32).toString("hex");
  const events = observations({ data: [{ id: "first", title: "private" }, { id: "second" }] }, key);
  assert.deepEqual(Object.keys(events[0]), ["type", "id"]);
  assert(!JSON.stringify(events).includes("private"));
  assert.throws(() => observations({ data: [{ id: "../invalid" }] }, key));
  assert.throws(() => observations({ data: Array(101).fill({ id: "x" }) }, key));
  const listen = async () => {
    const server = await observer(key, inbox);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    return server;
  };
  const server = await listen();
  const port = server.address().port;
  try {
    await assert.rejects(send(events[0], "wrong", port), /refused/);
    await assert.rejects(send({ ...events[0], type: "unknown" }, key, port), /refused/);
    await assert.rejects(send({ ...events[0], extra: true }, key, port), /refused/);
    assert.deepEqual(await readdir(inbox), []);
    assert.equal(await send(events[1], key, port), 201);
    const race = await Promise.all([send(events[0], key, port), send(events[0], key, port)]);
    assert.deepEqual(race.sort(), [201, 204]);
  } finally {
    await new Promise(done => server.close(done));
  }
  const later = observations({ data: [{ id: "later" }] }, key)[0];
  await assert.rejects(send(later, key, port), /unavailable/);
  const restarted = await listen();
  try {
    assert.equal(await send(events[0], key, restarted.address().port), 204);
    assert.equal(await send(later, key, restarted.address().port), 201);
    assert.deepEqual((await readdir(inbox)).sort(), [...events, later].map(event => event.id).sort());
  } finally {
    await new Promise(done => restarted.close(done));
  }
}

export async function verifyDeployments({ scratch, executable, catalog, run }) {
  const composeSample = [
    "services:", "  app:", "    depends_on:", "      redis: {condition: service_healthy}",
    "      redis-cache:", "        condition: service_started", "      minio-init:", "        required: false",
    "    environment:", "      redis: enabled", "    networks:", "      - redis",
    "  worker:", "    depends_on:", "      - redis", "      - app", "  redis:", "    image: redis",
    "volumes:", "  redis:",
  ];
  assert.equal(pruneComposeYaml(composeSample.join("\n"), new Set(["redis", "minio-init"])),
    composeSample.filter((_, i) => ![3, 6, 7, 14, 16, 17].includes(i)).join("\n"));
  const modes = ["modular-monolith", "api-worker", "microservice"];
  const worker = '  worker:\n    profiles: ["background"]';
  assert.equal(separateWorker("  worker:\n    build: ."), worker + "\n    build: .");
  for (const bad of ["    worker:", "  worker-old:", "  worker:\n  worker:", worker])
    assert.throws(() => separateWorker(bad));

  const generate = (name, id, flags, code = 0) =>
    run(process.execPath, [executable, name, "--template", id, "--yes", "--no-install", ...flags], scratch, code);
  const reject = (id, flags) => {
    generate("invalid-profile", id, flags, 1);
    assert(!existsSync(join(scratch, "invalid-profile")));
  };
  for (const { id, providers, deployments } of catalog.frameworks) {
    if (id === "rust") continue;
    assert.deepEqual(deployments, modes);
    reject(id, ["--deployment", "api-worker", "--features", "notifications"]);
    reject(id, ["--deployment", "microservice", "--preset", "auth-rbac"]);
    for (const db of providers) {
      for (const variant of [...modes, "worker-only"]) {
        const reduced = variant === "worker-only";
        const mode = reduced ? "api-worker" : variant;
        const name = [id, db, variant].join("-");
        const split = mode === "api-worker";
        const pilot = mode === "microservice";
        const flags = reduced ? ["--features", "email-worker"] : pilot ? ["--features", "notifications"] : ["--preset", split ? "full" : "minimal"];
        generate(name, id, ["--database", db, "--deployment", mode, "--mode", split ? "docker" : "manual", ...flags]);
        const project = join(scratch, name);
        const read = file => readFile(join(project, file), "utf8");
        const meta = JSON.parse(await read("backend-template.json"));
        assert.equal(meta.deployment, mode);
        assert.equal(meta.features.includes("email-worker"), split);
        assert.equal(meta.features.includes("notifications"), pilot || split);
        const compose = (await read(frameworks[id].composeFile)).replaceAll("\r\n", "\n");
        assert.equal(compose.includes(worker), split, name);
        if (id === "golang") assert.equal(compose.includes("uploads_data:"), split && !reduced, name);
        assert.equal((await read("GETTING-STARTED.md")).includes("--profile background"), split);
        assert((await read("DEPLOYMENT.md")).includes(mode));
        assert.equal(existsSync(join(project, "deployment/observer.mjs")), pilot);
        if (pilot) {
          assert((await read("deployment/OBSERVER.md")).includes("notification.observed.v1"));
          if (id === "laravel" && db === "postgresql") await verifyObserver(project, scratch);
        }
        if (process.env.CHECK_DEPLOYMENT_COMPOSE === "true") {
          const services = args => run("docker", ["compose", ...args, "config", "--services"], project).trim().split(/\s+/);
          const api = services([]);
          assert(api.includes("app") && !api.includes("worker"), name);
          assert(api.includes(db === "mysql" ? "mysql" : "postgres"), name);
          assert.equal(services(["--profile", "background"]).includes("worker"), split, name);
        }
      }
    }
  }
  reject("golang", ["--deployment", "unknown"]);
  reject("nestjs", ["--deployment", "api-worker", "--deployment", "modular-monolith"]);
  assert.deepEqual(catalog.frameworks.find(item => item.id === "rust").deployments, ["modular-monolith", "api-worker", "microservice"]);
  for (const mode of ["api-worker", "microservice"]) reject("rust", ["--deployment", mode]);
  generate("rust-monolith", "rust", ["--deployment", "modular-monolith"]);
  console.log("Deployment profiles, worker isolation, observation replay and unsupported selections passed");
}
