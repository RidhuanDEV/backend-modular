import { createHash } from "node:crypto";
import { constants, copyFile, mkdir, readFile, realpath, writeFile, readdir } from "node:fs/promises";
import { basename, dirname, join, resolve, relative, isAbsolute } from "node:path";
import { objectRecord, readManifest } from "../templates.js";
import type { ProjectAnswers, TemplateManifest } from "../types.js";
import { templateRegistry } from "../templates.js";

export async function verifySnapshot(source: string, manifest: Pick<TemplateManifest, "files">): Promise<void> {
  if (!("gitignore.template" in manifest.files) || Object.keys(manifest.files).length === 0) throw new Error("Template ignore asset is missing");
  for (const [path, expected] of Object.entries(manifest.files)) {
    const target = resolve(source, path);
    const rel = relative(source, target);
    if (isAbsolute(rel) || rel.startsWith("..") || /(^|[\\/])\.git([\\/]|$)/.test(path)) throw new Error("Unsafe template manifest path");
    if (await realpath(target) !== target) throw new Error("Linked template file");
    const actual = createHash("sha256").update(await readFile(target)).digest("hex");
    if (actual !== expected) throw new Error(`Template checksum mismatch: ${path}. Reinstall the CLI package.`);
  }
}
export async function copyTemplate(source: string, answers: ProjectAnswers): Promise<TemplateManifest> {
  const manifest = await readManifest(source, answers.templateId);
  if (!manifest.databaseProviders.includes(answers.databaseProvider)) throw new Error("Database provider is not supported by this snapshot");
  await verifySnapshot(source, manifest);
  const directories = new Set([answers.targetDirectory]);
  async function ensureParent(directory: string): Promise<void> {
    if (directories.has(directory)) return;
    await ensureParent(dirname(directory));
    await mkdir(directory);
    directories.add(directory);
  }
  for (const path of Object.keys(manifest.files)) {
    const name = basename(path);
    const output = name === "gitignore.template" ? ".gitignore" :
      name === "gitattributes.template" ? ".gitattributes" : name;
    const directory = join(answers.targetDirectory, dirname(path));
    await ensureParent(directory);
    await copyFile(join(source, path), join(directory, output), constants.COPYFILE_EXCL);
  }
  if (answers.databaseProvider === "mysql") {
    const compose = templateRegistry[answers.templateId].composeFile;
    const variant = compose === "docker-compose.yml" ? "docker-compose.mysql.yml" : "compose.mysql.yaml";
    await writeFile(join(answers.targetDirectory, compose), await readFile(join(source, variant)));
    await writeFile(join(answers.targetDirectory, ".env.example"), await readFile(join(source, ".env.mysql.example")));
  }
  // MinIO's option parser otherwise treats a dash-prefixed credential as a flag.
  // Normalize generated deployment files after provider selection; snapshots stay intact.
  for (const file of ["scripts/init-bucket.sh", templateRegistry[answers.templateId].composeFile, "compose.mysql.yaml"]) {
    if (!(file in manifest.files)) continue;
    const path = join(answers.targetDirectory, file);
    const text = await readFile(path, "utf8");
    const normalized = text.replaceAll(/\bmc alias set (?!--)/g, "mc alias set -- ");
    if (normalized !== text) await writeFile(path, normalized);
  }
  await writeFile(
    join(answers.targetDirectory, "backend-template.json"),
    JSON.stringify(
      {
        schemaVersion: 1,
        template: answers.templateId,
        ...(answers.deployment ? { deployment: answers.deployment } : {}),
        databaseProvider: answers.databaseProvider,
        features: answers.features,
        source: manifest.source,
      },
      null,
      2,
    ) + "\n",
    { flag: "wx" },
  );
  return manifest;
}
export async function updateNodePackage(target: string, name: string): Promise<void> {
  for (const file of ["package.json", "package-lock.json"]) {
    const value: unknown = JSON.parse(await readFile(join(target, file), "utf8"));
    const record = objectRecord(value, file);
    record.name = name;
    if (file === "package.json") record.private = true;
    else {
      const packages = objectRecord(record.packages, "lock packages");
      objectRecord(packages[""], "lock root").name = name;
    }
    await writeFile(join(target, file), `${JSON.stringify(record, null, 2)}\n`);
  }
}
export async function transformText(
  dir: string,
  transform: (content: string, name: string, relativePath: string) => string,
  rootDir: string = dir,
): Promise<void> {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      await transformText(path, transform, rootDir);
      continue;
    }
    const relativePath = relative(rootDir, path).replaceAll("\\", "/");
    if (relativePath === "backend-template.json" || relativePath === "template-manifest.json") continue;
    if (entry.isFile() && (/\.(go|cs|csproj|slnx|props|json|ya?ml|md|sh|ps1|py|example)$/.test(entry.name) || ["go.mod", "Dockerfile", "Makefile"].includes(entry.name))) {
      const text = await readFile(path, "utf8");
      const transformed = transform(text, entry.name, relativePath);
      if (text !== transformed) await writeFile(path, transformed);
    }
  }
}
