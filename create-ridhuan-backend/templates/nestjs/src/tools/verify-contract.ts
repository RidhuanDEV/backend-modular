import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { endpointRegistry } from "../common/endpoint/endpoint.registry";

interface ContractEndpoint {
  id: string;
  method: string;
  path: string;
  permission?: string;
  status: number;
  audit: string;
  cache: string;
  rateLimit: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function contractEndpoint(value: unknown): value is ContractEndpoint {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    typeof value.method === "string" &&
    typeof value.path === "string" &&
    (value.permission === undefined || typeof value.permission === "string") &&
    typeof value.status === "number" &&
    typeof value.audit === "string" &&
    typeof value.cache === "string" &&
    typeof value.rateLimit === "string"
  );
}

function isRegistryId(value: string): value is keyof typeof endpointRegistry {
  return Object.hasOwn(endpointRegistry, value);
}

export async function verifyContract(root: string): Promise<void> {
  const raw: unknown = JSON.parse(
    await readFile(
      resolve(root, "contracts", "express-endpoints.json"),
      "utf8",
    ),
  );
  if (
    !isRecord(raw) ||
    !Array.isArray(raw.endpoints) ||
    !raw.endpoints.every(contractEndpoint)
  )
    throw new Error("Invalid Express contract fixture");
  const allExpected: ContractEndpoint[] = [...raw.endpoints];
  // @feature:notifications:start
  const extensionRaw: unknown = JSON.parse(
    await readFile(
      resolve(root, "contracts", "notification-endpoints.json"),
      "utf8",
    ),
  );
  if (
    !isRecord(extensionRaw) ||
    !Array.isArray(extensionRaw.endpoints) ||
    !extensionRaw.endpoints.every(contractEndpoint)
  )
    throw new Error("Invalid Notifications contract fixture");
  allExpected.push(...extensionRaw.endpoints);
  // @feature:notifications:end
  const expected = (() => {
    // @feature:auth && rbac && audit && redis && uploads && notifications:start
    if (
      allExpected.length !== Object.keys(endpointRegistry).length ||
      new Set(allExpected.map((entry) => entry.id)).size !== allExpected.length
    )
      throw new Error(
        "Express baseline or notification extensions differ from NestJS",
      );
    return allExpected;
    // @feature:auth && rbac && audit && redis && uploads && notifications:else
    const active = allExpected.filter((entry) => isRegistryId(entry.id));
    if (active.length !== Object.keys(endpointRegistry).length)
      throw new Error("Active NestJS registry endpoints missing from contract");
    return active;
    // @feature:auth && rbac && audit && redis && uploads && notifications:end
  })();
  for (const endpoint of expected) {
    if (!isRegistryId(endpoint.id))
      throw new Error(`Missing NestJS endpoint: ${endpoint.id}`);
    const actual = endpointRegistry[endpoint.id];
    for (const property of ["method", "path", "status"] as const) {
      if (actual[property] !== endpoint[property])
        throw new Error(`Express contract differs: ${endpoint.id}.${property}`);
    }
    // @feature:audit:start
    if (actual.audit !== endpoint.audit)
      throw new Error(`Express contract differs: ${endpoint.id}.audit`);
    // @feature:audit:end
    // @feature:redis:start
    if (actual.cache !== endpoint.cache)
      throw new Error(`Express contract differs: ${endpoint.id}.cache`);
    // @feature:redis:end
    // @feature:auth:start
    if (actual.rateLimit !== endpoint.rateLimit)
      throw new Error(`Express contract differs: ${endpoint.id}.rateLimit`);
    // @feature:auth:end
    // @feature:rbac:start
    if (
      endpoint.permission !== undefined &&
      actual.permission !== endpoint.permission
    )
      throw new Error(`Express contract differs: ${endpoint.id}.permission`);
    // @feature:rbac:end
  }
}

if (require.main === module)
  verifyContract(process.cwd())
    .then(() =>
      process.stdout.write(
        "Express endpoint contract matches NestJS registry.\n",
      ),
    )
    .catch((error: unknown) => {
      process.stderr.write(
        `${error instanceof Error ? error.message : "Contract verification failed"}\n`,
      );
      process.exitCode = 1;
    });
