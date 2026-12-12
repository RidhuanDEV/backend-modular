import { randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ProjectAnswers, ScaffoldResult } from "../types.js";
import { pruneComposeYaml } from "./prune.js";
import { commonEnv, environmentFile, replaceEnv } from "./env.js";
import { copyTemplate, updateNodePackage } from "./files.js";
export async function scaffoldExpress(source: string, answers: ProjectAnswers): Promise<ScaffoldResult> {
  const env = replaceEnv(await readFile(join(source, environmentFile(answers)), "utf8"), { ...commonEnv(answers), USER_PASSWORD: randomBytes(24).toString("base64url") });
  await copyTemplate(source, answers);
  if (answers.databaseProvider === "mysql") {
    const override = join(answers.targetDirectory, "docker-compose.override.yml");
    const text = await readFile(override, "utf8");
    await writeFile(override, pruneComposeYaml(text, new Set(["postgres"])));
  }
  await updateNodePackage(answers.targetDirectory, answers.packageName);
  await writeFile(join(answers.targetDirectory, ".env"), env, { flag: "wx", mode: 0o600 });
  return { projectDirectory: answers.targetDirectory, templateId: "express-typescript" };
}
