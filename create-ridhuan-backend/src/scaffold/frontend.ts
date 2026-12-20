import { constants, copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { readFeatureManifest } from "../features.js";
import { frontends } from "../frontends.mjs";
import { command } from "../process.js";
import { objectRecord, templateRegistry } from "../templates.js";
import type { DatabaseProvider, FeatureId, FrontendId, ProjectAnswers, TemplateDescriptor, TemplateId } from "../types.js";
import { updateNodePackage, verifySnapshot } from "./files.js";
import { applyFeaturePruning } from "./prune.js";

/** What a frontend has to know about the backend next to it. */
export interface PairedBackend {
  readonly label: string;
  readonly composeFile: string;
  /** The Compose service that answers HTTP, and its port inside the network. */
  readonly service: string;
  readonly containerPort: number;
  readonly hostPort: number;
  /** Omitted when the backend has no rate limit by address. */
  readonly proxySetting?: string;
}
export interface PairedProject {
  readonly projectName: string;
  readonly packageName: string;
  readonly deploymentName: string;
  readonly databaseProvider: DatabaseProvider;
  readonly features: readonly FeatureId[];
  readonly backend: PairedBackend;
}

/** Which setting makes a backend read the visitor's address from the frontend's proxy. */
const proxySettings: Readonly<Record<TemplateId, string>> = {
  "express-typescript": "TRUST_PROXY_HOPS=1",
  nestjs: "TRUST_PROXY_HOPS=1",
  golang: "TRUST_PROXY_HOPS=1",
  fastapi: "FORWARDED_ALLOW_IPS",
  dotnet: "Proxy__KnownProxies__0",
  springboot: "FORWARD_HEADERS_STRATEGY=native",
  laravel: "TRUST_PROXY",
};
const cookieKey = /^(REFRESH_TOKEN_TRANSPORT|RefreshCookie__Transport)=.*$/m;

async function readFiles(source: string, id: FrontendId): Promise<Record<string, string>> {
  const raw: unknown = JSON.parse(await readFile(join(source, "template-manifest.json"), "utf8"));
  const manifest = objectRecord(raw, "frontend manifest");
  if (manifest.schemaVersion !== 2 || manifest.id !== id) throw new Error("Invalid frontend manifest");
  const files: Record<string, string> = {};
  for (const [path, hash] of Object.entries(objectRecord(manifest.files, "frontend file hashes"))) {
    if (typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash)) throw new Error("Invalid frontend file hash");
    files[path] = hash;
  }
  return files;
}

export function pairedProject(answers: ProjectAnswers): PairedProject {
  const descriptor: TemplateDescriptor = templateRegistry[answers.templateId];
  const { label, composeFile, httpService = "app", containerPort } = descriptor;
  const backend = {
    label, composeFile, containerPort, service: httpService, hostPort: answers.appPort,
    proxySetting: proxySettings[answers.templateId],
  };
  return { ...answers, backend };
}

/** Writes `frontend/` next to the generated `backend/`, and the files that join them. */
export async function scaffoldFrontend(
  root: string,
  workspace: string,
  id: FrontendId,
  project: PairedProject,
): Promise<void> {
  const source = join(root, "templates", id);
  const target = join(workspace, "frontend");
  const files = await readFiles(source, id);
  await verifySnapshot(source, { files });
  for (const path of Object.keys(files)) {
    const name = basename(path).replace(/^(gitignore|gitattributes)\.template$/, ".$1");
    const directory = join(target, dirname(path));
    await mkdir(directory, { recursive: true });
    await copyFile(join(source, path), join(directory, name), constants.COPYFILE_EXCL);
  }
  const manifest = await readFeatureManifest(source);
  if (!manifest) throw new Error("Frontend snapshot has no template-features.json");
  await applyFeaturePruning(target, manifest, project.features, project.databaseProvider);
  // Removed feature blocks leave double blank lines, which the project's own format check refuses.
  for (const path of Object.keys(files).filter(path => /\.(ts|tsx|vue|css|md)$/.test(path))) {
    const file = join(target, path);
    const text = await readFile(file, "utf8").catch(() => "");
    const tidy = text.replace(/\n{3,}/g, "\n\n");
    if (tidy !== text) await writeFile(file, tidy);
  }
  await updateNodePackage(target, `${project.packageName}-frontend`);
  await writeFile(join(target, ".env"), `BACKEND_URL=http://127.0.0.1:${project.backend.hostPort}\n`, { flag: "wx" });
  await writeWorkspace(workspace, id, project);
}

/** The frontend never sees the refresh token, so the backend must send it as a cookie. */
export async function useRefreshCookie(backend: string): Promise<void> {
  const path = join(backend, ".env");
  const env = await readFile(path, "utf8");
  if (!cookieKey.test(env)) throw new Error("Backend .env has no refresh token transport setting");
  await writeFile(path, env.replace(cookieKey, "$1=cookie"));
}

async function writeWorkspace(workspace: string, id: FrontendId, project: PairedProject): Promise<void> {
  const { backend } = project;
  const { service } = backend;
  const frontend = frontends[id];
  const write = (name: string, text: string) => writeFile(join(workspace, name), text, { flag: "wx" });
  await write("compose.yaml", `# The whole application behind http://localhost:3000.
name: ${project.deploymentName}
include:
  - path: backend/${backend.composeFile}
    project_directory: backend
    env_file: backend/.env
services:
  frontend:
    build: ./frontend
    environment:
      BACKEND_URL: http://${service}:${backend.containerPort}
    ports: ["127.0.0.1:\${FRONTEND_PORT:-3000}:8080"]
    depends_on:
      ${service}: {condition: service_healthy}
    mem_limit: 128m
    read_only: true
    tmpfs: ["/tmp", "/etc/nginx/conf.d:uid=101,gid=101"]
    cap_drop: [ALL]
    security_opt: ["no-new-privileges:true"]
    logging:
      driver: json-file
      options: {max-size: "10m", max-file: "3"}
`);
  await write("README.md", `# ${project.projectName}

${backend.label} API with a ${frontend.label} admin interface. The two folders are independent projects: no shared package, no monorepo tool.

| Folder | What it is | Start here |
|---|---|---|
| \`backend/\` | ${backend.label}, ${project.databaseProvider} | [Getting started](backend/GETTING-STARTED.md), [README](backend/README.md), [developer guide](backend/docs/GUIDEBOOK.md) |
| \`frontend/\` | ${frontend.label}, ${frontend.hint} | [README](frontend/README.md), [architecture](frontend/docs/ARCHITECTURE.md), [API contract](frontend/docs/API-CONTRACT.md) |

## Develop

1. Start the backend with the steps in [backend/GETTING-STARTED.md](backend/GETTING-STARTED.md). It listens on http://localhost:${backend.hostPort}.
2. In \`frontend/\`, run \`npm ci\` once, then \`npm run dev\`.
3. Open http://localhost:5173 and sign in with the administrator from \`backend/.env\`.

The development server sends \`/api\` to the address in \`frontend/.env\`. The browser therefore sees one origin, and no CORS setting is needed.

## Run everything in containers

\`\`\`sh
docker compose up --build -d --wait
\`\`\`

Then run the seed step from [backend/GETTING-STARTED.md](backend/GETTING-STARTED.md) inside \`backend/\` and open http://localhost:3000. Use \`localhost\`, not an IP address: browsers keep the secure sign-in cookie only on HTTPS or localhost.

## Before production

- Serve the frontend over HTTPS. Sign-in fails without it, because the refresh cookie is \`Secure\`.
${backend.proxySetting === undefined ? "" : `- Let the backend trust the frontend's proxy with \`${backend.proxySetting}\` in \`backend/.env\`. Without it, every visitor shares one rate limit. Do this only when the backend port is not reachable from outside.
`}- Set the public address in \`CORS_ORIGINS\` or the matching setting of the backend.
`);
  await write("AGENTS.md", `# ${project.projectName}: rules for both folders

Read [backend/AGENTS.md](backend/AGENTS.md) before changing the backend and [frontend/AGENTS.md](frontend/AGENTS.md) before changing the frontend. This file covers only what joins them.

1. **The backend decides.** Validation and permission checks in the frontend are for people. The backend repeats every one of them.
2. **Change both registries together.** Each request has one entry in the backend's endpoint registry and one in \`frontend/src/core/api/endpoints.ts\`. Method, path, permission, input limits and reply fields must match.
3. **Keep limits equal.** \`frontend/src/core/api/schemas.ts\` repeats the backend's limits. Update it, its tests and \`frontend/docs/API-CONTRACT.md\` in the same change.
4. **Keep the folders independent.** Do not import across them or add a shared package.
5. **Never move the refresh token into JavaScript.** It stays in the \`httpOnly\` cookie. The access token stays in memory.
6. **Verify both sides.** Run the backend's checks, then \`npm run verify\` in \`frontend/\`.
`);
  await write("CLAUDE.md", "@AGENTS.md\n");
  await write(".gitignore", ".env\n.env.*\n!.env.example\n!.env.mysql.example\nnode_modules/\n");
}

export function installFrontend(workspace: string): void {
  const result = command("npm", ["ci"], join(workspace, "frontend"), true);
  if (result.error || result.status !== 0)
    throw new Error("Frontend installation failed. Project files are preserved. In frontend/ run: npm ci");
}

export function frontendSteps(noInstall: boolean): string[] {
  return [
    "cd ../frontend",
    ...(noInstall ? ["npm ci"] : []),
    "npm run dev",
    "# App: http://localhost:5173. Sign in with the administrator from backend/.env.",
  ];
}
