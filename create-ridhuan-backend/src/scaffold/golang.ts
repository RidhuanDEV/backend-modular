import { randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ProjectAnswers, ScaffoldResult } from "../types.js";
import { commonEnv, environmentFile, replaceEnv } from "./env.js";
import { copyTemplate, transformText } from "./files.js";
export function rewriteGoModuleReferences(content: string, identity: string, modulePath: string): string {
  const escaped = identity.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`(?<!:\\/\\/)(?<![A-Za-z0-9._-])${escaped}(?![A-Za-z0-9._-])`, "g");
  return content.replace(pattern, () => modulePath);
}
export async function scaffoldGolang(source: string, answers: ProjectAnswers): Promise<ScaffoldResult> {
  if (!answers.goModulePath) throw new Error("Go module path is required");
  const env = replaceEnv(await readFile(join(source, environmentFile(answers)), "utf8"), { ...commonEnv(answers), USER_PASSWORD: randomBytes(24).toString("base64url"), OTEL_SERVICE_NAME: answers.deploymentName });
  const manifest = await copyTemplate(source, answers);
  const modulePath = answers.goModulePath;
  await transformText(answers.targetDirectory, (content, _name, relativePath) =>
    relativePath === "backend-template.json" || relativePath === "template-manifest.json"
      ? content
      : rewriteGoModuleReferences(content, manifest.identity, modulePath),
  );
  await writeFile(join(answers.targetDirectory, ".env"), env, { flag: "wx", mode: 0o600 });
  return { projectDirectory: answers.targetDirectory, templateId: "golang" };
}
