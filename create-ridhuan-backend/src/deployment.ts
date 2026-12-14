import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { startWorker, workerCommand } from "./instructions.js";
import { templateRegistry } from "./templates.js";
import type { Deployment, FeatureId, ProjectAnswers } from "./types.js";

export function deploymentOptions(features: readonly FeatureId[]): Deployment[] {
  const options: Deployment[] = ["modular-monolith"];
  if (features.includes("email-worker")) options.push("api-worker");
  if (features.includes("notifications")) options.push("microservice");
  return options;
}

export function validateDeployment(deployment: Deployment | undefined, features: readonly FeatureId[]): void {
  if (deployment && !deploymentOptions(features).includes(deployment)) {
    const required = deployment === "api-worker" ? "email-worker" : "notifications";
    throw new Error(`--deployment ${deployment} requires the ${required} feature`);
  }
}

export function separateWorker(compose: string): string {
  const lines = compose.split("\n");
  const workers = lines.flatMap((line, index) => line.trimEnd() === "  worker:" ? [index] : []);
  const [start] = workers;
  if (start === undefined || workers.length !== 1)
    throw new Error("Expected exactly one native Compose worker");
  for (const line of lines.slice(start + 1)) {
    if (!line.trim() || line.trimStart().startsWith("#")) continue;
    if (!line.startsWith("    ")) break;
    if (line.startsWith("    profiles:")) throw new Error("Worker already owns a profile");
  }
  lines.splice(start + 1, 0, '    profiles: ["background"]');
  return lines.join("\n");
}

export async function writeObserver(targetDirectory: string): Promise<void> {
  const directory = join(targetDirectory, "deployment");
  await mkdir(directory);
  for (const file of ["observer.mjs", "OBSERVER.md"]) {
    await writeFile(join(directory, file), await readFile(new URL("./" + file, import.meta.url)), { flag: "wx" });
  }
}

export async function writeDeployment(answers: ProjectAnswers, pruned: boolean): Promise<void> {
  const { deployment, targetDirectory, templateId, features, databaseProvider } = answers;
  if (!deployment) return;
  const split = deployment === "api-worker";
  const pilot = deployment === "microservice";
  const worker = features.includes("email-worker");
  const compose = templateRegistry[templateId].composeFile;
  if (split) {
    const path = join(targetDirectory, compose);
    const updated = separateWorker(await readFile(path, "utf8"));
    await writeFile(path, updated);
  }
  const notes = [
    "# Deployment · " + deployment,
    `Backend **${templateId}** on **${databaseProvider}**. Follow [GETTING-STARTED](GETTING-STARTED.md) for the selected setup. Keep the selected schema and run its migration once before starting replicas. Check /ready before switching traffic.`,
    "Keep domain state behind the owning module's public facade. Avoid import cycles and direct writes to another module's tables. The API and native worker use one release and one application database.",
  ];
  if (worker) {
    notes.push("## Email outbox",
      "The native worker owns SMTP delivery. Provision the same application environment and database for both roles. Keep SMTP disabled until a safe sink has been verified. Delivery is at least once. Preserve job IDs and leases during rollback.",
      `For a manual launch, run the API first. From the project root in a second terminal run \`${workerCommand(answers, pruned)}\`.`);
    if (split) {
      notes.push(`In Compose the API starts without the worker. Start the background role separately with \`${startWorker}\`. Pause it with \`docker compose --profile background stop worker\`. Resume with the same start command. For a new image, rebuild the worker before resuming.`,
        "Monitor backlog age, retries and delivery failures. To roll back, stop claiming new jobs, drain in-flight leases, restore the compatible worker image and resume. Never reset the outbox.");
    } else {
      notes.push("Compose starts both roles together. Keep the worker in the same release even when it runs as a separate process.");
    }
  } else {
    notes.push("No email worker is installed. Do not enable SMTP delivery.");
  }
  if (pilot) {
    await writeObserver(targetDirectory);
    notes.push("## Notification observation service",
      "Follow the [pilot runbook](deployment/OBSERVER.md) for the independent loopback service. It records pseudonymous observations from an authorized API page. No database credentials, SMTP connection or live cutover is required.");
  }
  await writeFile(join(targetDirectory, "DEPLOYMENT.md"), notes.join("\n\n") + "\n", { flag: "wx" });
}
