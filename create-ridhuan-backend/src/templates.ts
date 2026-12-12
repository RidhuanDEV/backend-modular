import { frameworks } from "./frameworks.mjs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { DatabaseProvider, TemplateDescriptor, TemplateId, TemplateManifest, ProjectAnswers } from "./types.js";

export const templateRegistry = frameworks satisfies {
  [Id in TemplateId]: TemplateDescriptor & { readonly id: Id };
};

export function usesLocalStorage(answers: Pick<ProjectAnswers, "templateId" | "uploadStorage" | "s3DockerEndpoint">): boolean {
  const endpoint = new URL(answers.s3DockerEndpoint);
  return answers.uploadStorage === "s3" && endpoint.origin === `http://${templateRegistry[answers.templateId].storageHost}` &&
    endpoint.pathname === "/" && !endpoint.search && !endpoint.hash;
}

export function objectRecord(value: unknown, description: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`Invalid ${description}`);
  return value as Record<string, unknown>;
}
export async function readManifest(source: string, id: TemplateManifest["id"]): Promise<TemplateManifest> {
  const value: unknown = JSON.parse(await readFile(join(source, "template-manifest.json"), "utf8"));
  const manifest = objectRecord(value, "template manifest");
  const provenance = objectRecord(manifest.source, "template source");
  const requirements = objectRecord(manifest.requirements, "runtime requirements");
  const files = objectRecord(manifest.files, "template file hashes");
  const providers: unknown = manifest.schemaVersion === 1 ? ["postgresql"] : manifest.databaseProviders;
  if (!Array.isArray(providers) || providers.length === 0 ||
      providers.some((provider: unknown) => provider !== "postgresql" && provider !== "mysql") ||
      new Set(providers).size !== providers.length) throw new Error("Invalid database capabilities");
  const databaseProviders: DatabaseProvider[] = providers.map((provider: unknown) => {
    if (provider === "postgresql" || provider === "mysql") return provider;
    throw new Error("Invalid database provider");
  });
  if (manifest.schemaVersion !== 1 && manifest.schemaVersion !== 2 || manifest.id !== id || typeof manifest.identity !== "string" ||
      typeof provenance.repository !== "string" || typeof provenance.dirty !== "boolean" ||
      !(typeof provenance.commit === "string" && /^[a-f0-9]{40}$/.test(provenance.commit) || manifest.schemaVersion === 2 && provenance.commit === null && provenance.dirty === true)) throw new Error("Invalid template provenance");
  for (const [key, requirement] of Object.entries(requirements)) {
    if (!["node", "rust", "go", "dotnet", "python", "uv", "java", "maven", "php", "composer", "phpExtensions"].includes(key) || (key === "phpExtensions" ? !Array.isArray(requirement) || requirement.some((item: unknown) => typeof item !== "string" || !/^[a-z][a-z0-9_]*$/.test(item)) : typeof requirement !== "string")) throw new Error("Invalid runtime requirement");
  }
  if (id === "springboot" && (requirements.java !== "25" || typeof requirements.maven !== "string" || !/^3\.9\.\d+$/.test(requirements.maven))) throw new Error("Invalid Java/Maven requirements");
  if (id === "laravel" && (typeof requirements.php !== "string" || typeof requirements.composer !== "string" || !Array.isArray(requirements.phpExtensions))) throw new Error("Invalid PHP/Composer requirements");
  const hashes: Record<string, string> = {};
  for (const [path, hash] of Object.entries(files)) {
    if (typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash)) throw new Error("Invalid template file hash");
    hashes[path] = hash;
  }
  return { schemaVersion: manifest.schemaVersion, databaseProviders, id, identity: manifest.identity,
    source: { repository: provenance.repository, commit: typeof provenance.commit === "string" ? provenance.commit : null, dirty: provenance.dirty },
    requirements: {
      ...(typeof requirements.rust === "string" ? { rust: requirements.rust } : {}),
      ...(typeof requirements.java === "string" ? { java: requirements.java } : {}),
      ...(typeof requirements.maven === "string" ? { maven: requirements.maven } : {}),
      ...(typeof requirements.php === "string" ? { php: requirements.php } : {}),
      ...(typeof requirements.composer === "string" ? { composer: requirements.composer } : {}),
      ...(Array.isArray(requirements.phpExtensions) ? { phpExtensions: requirements.phpExtensions.map((item: unknown) => { if (typeof item !== "string") throw new Error("Invalid PHP extension"); return item; }) } : {}),
      ...(typeof requirements.node === "string" ? { node: requirements.node } : {}),
      ...(typeof requirements.go === "string" ? { go: requirements.go } : {}),
      ...(typeof requirements.dotnet === "string" ? { dotnet: requirements.dotnet } : {}),
      ...(typeof requirements.python === "string" ? { python: requirements.python } : {}),
      ...(typeof requirements.uv === "string" ? { uv: requirements.uv } : {}),
    }, files: hashes };
}
