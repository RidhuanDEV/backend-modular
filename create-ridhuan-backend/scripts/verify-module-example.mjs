import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { command } from "../dist/process.js";

// All commands are fixed here. Never execute shell text from a guide or project metadata.
const generators = {
  "express-typescript": ["npm run make:crud -- payment-history", "already exists"],
  nestjs: ["npm run generate:feature -- payment-histories", "already registered"],
  fastapi: ["uv run --locked backend generate-module payment_history", "Module already exists"],
  laravel: ["php artisan make:backend-module PaymentHistory", "Existing module is preserved"],
  springboot: ["java -jar target/app.jar --app.mode=generate-module --module.name=PaymentHistory", "Module already registered"],
};

function snippets(guide, language) {
  return guide.split("```" + language + "\n").slice(1).map(block => block.split("```")[0]);
}

async function verifyManualExample(project, id, guide, run) {
  if (id === "golang") {
    const blocks = snippets(guide, "go");
    assert.equal(blocks.length, 1);
    await writeFile(join(project, "internal/httpapi/payment_history_example_test.go"), `package httpapi
import "testing"
func TestPaymentHistoryGuide(t *testing.T) {
    entries := []Endpoint{
${blocks[0]}
    }
    if len(entries) != 1 || entries[0].Public || entries[0].Permission != "read_payment_history" {
        t.Fatal("expected one permission-protected endpoint")
    }
}
`, { flag: "wx" });
    run("go", ["test", "-p", "1", "./internal/httpapi", "-run", "^TestPaymentHistoryGuide$"]);
    return;
  }
  assert.equal(id, "dotnet");
  const blocks = snippets(guide, "csharp");
  assert.equal(blocks.length, 2);
  const [dto, query] = blocks;
  assert(query.includes(".Where(entry => entry.OwnerId == ownerId)") && query.includes(".ToListAsync(ct)"));
  const folder = "src/VerifiedApi.Infrastructure";
  await writeFile(join(project, folder, "GuideExample.cs"), `using Microsoft.EntityFrameworkCore;
namespace GuideExample;
${dto}
public record Entry(Guid Id, Guid OwnerId, string Reference, DateTimeOffset CreatedAt);
public class GuideDb : DbContext { public DbSet<Entry> PaymentHistory => Set<Entry>(); }
public class Store(GuideDb db) {
${query}
}
`, { flag: "wx" });
  run("dotnet", ["build", folder, "-c", "Release", "--no-restore", "-m:1"]);
}

async function verifyAccess(id, read) {
  if (id === "fastapi") {
    const routes = JSON.parse(await read("contracts/endpoints.json")).filter(op => op.module === "payment_history");
    assert.equal(routes.length, 1);
    assert.equal(routes[0].authenticated, true);
    assert.equal(routes[0].method, "GET");
    return ["contracts/endpoints.json", "src/app/modules/payment_history/router.py"];
  }
  if (id === "nestjs") {
    const controller = "src/modules/payment-histories/payment-histories.controller.ts";
    const source = await read(controller);
    assert(source.includes('Controller("api/payment-histories")'));
    const [, body] = source.split("export class PaymentHistoriesController {");
    assert(body?.trimEnd().endsWith("}"));
    assert.equal(body.trimEnd().slice(0, -1)
      .split("\n").filter(line => !line.trim().startsWith("//")).join("").trim(), "");
    assert((await read("src/app.module.ts")).includes("PaymentHistoriesModule"));
    return [controller, "src/app.module.ts"];
  }
  if (id === "springboot") {
    const files = ["contracts/endpoints.json", "src/main/resources/contracts/endpoints.json"];
    const contract = JSON.parse(await read(files[0]));
    assert.deepEqual(JSON.parse(await read(files[1])), contract);
    const routes = contract.operations.filter(op => op.module === "paymenthistory");
    assert.equal(routes.length, 5);
    assert.equal(new Set(routes.map(op => op.id)).size, 5);
    assert(routes.every(op => op.internal === true && op.permission === "manage_paymenthistorys"));
    return files;
  }
  const php = id === "laravel";
  const registry = php ? "app/Modules/PaymentHistory/endpoints.php" : "src/core/http/endpoint-registry.ts";
  const lines = (await read(registry)).split("\n").filter(line => line.includes(
    php ? "new EndpointDefinition(" : 'module: "payment-history"'));
  assert.equal(lines.length, 5);
  for (const action of ["list", "get", "create", "update", "delete"]) {
    const key = php ? "EndpointId::payment_history_" + action + "," : '"payment-history.' + action + '":';
    const matches = lines.filter(line => line.includes(key));
    assert.equal(matches.length, 1, key);
    const permission = action === "list" || action === "get" ? "VIEW" : action.toUpperCase();
    const policy = php ? "true, 'manage_payment_history'," :
      `access: { kind: "internal", permission: PAYMENT_HISTORY_PERMISSIONS.${permission} }`;
    assert(matches[0].includes(policy), key);
  }
  return [registry, php ? "app/Support/Endpoint/EndpointId.php" : "src/modules/payment-history/payment-history.routes.ts"];
}

export async function verifyModuleExample(project, id) {
  const read = async path => (await readFile(join(project, path), "utf8")).replaceAll("\r\n", "\n");
  const guide = await read("docs/GUIDEBOOK.md");
  function run(tool, args) {
    const result = command(tool, args, project, true);
    assert.equal(result.status, 0, id + " guide example failed");
  }
  if (!Object.hasOwn(generators, id)) return verifyManualExample(project, id, guide, run);
  const [line, duplicate] = generators[id];
  assert(guide.split("\n").includes(line), id + " guide command drift");
  const [tool, ...args] = line.split(" ");
  // The Laravel consumer has already created PaymentHistory and checked its OpenAPI output.
  if (id !== "laravel") {
    const cli = join(project, "..", "node_modules/create-ridhuan-backend/dist/bin/index.js");
    run(process.execPath, [cli, "module", "add", "PaymentHistory", "--native"]);
  }
  const files = await verifyAccess(id, read);
  const before = await Promise.all(files.map(read));
  const retry = command(tool, args, project);
  assert(!retry.error && retry.status > 0 && (retry.stdout + retry.stderr).toLowerCase().includes(duplicate.toLowerCase()),
    id + " must reject repeat generation");
  assert.deepEqual(await Promise.all(files.map(read)), before, id + " duplicate changed registered files");
}
