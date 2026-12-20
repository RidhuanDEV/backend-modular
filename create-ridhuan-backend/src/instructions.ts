import { templateRegistry, usesLocalStorage } from "./templates.js";
import { ALL_FEATURES } from "./features.js";
import type { ProjectAnswers, TemplateManifest } from "./types.js";

export function projectGuide(source: string, answers: ProjectAnswers): string {
  const { features, databaseProvider } = answers;
  const missing = ALL_FEATURES.filter(id => !features.includes(id));
  const start = "## Start\n";
  const guide = source.replaceAll("\r\n", "\n");
  const [title, body, extra] = guide.split(start);
  if (!title || !body || extra !== undefined) throw new Error("Invalid developer guide");
  const context = `**Active database** \`${databaseProvider}\` · **Enabled features** ${features.join(", ") || "none"}\n\n`;
  if (missing.length === 0) return title + start + "\n" + context + body.trimStart();

  const access = features.includes("rbac")
    ? "Check the existing roles endpoint with no token (401), a user without the permission (403) and an authorized role (200)."
    : "This project has no RBAC. Keep permission-protected routes unregistered. Test 401 and 403 in the full fixture.";
  return title + start + "\n" + context +
    "Use [GETTING-STARTED](../GETTING-STARTED.md) for the selected provider and install mode. " +
    "Keep the generated .env private. See the [README](../README.md) and [codebase map](../AGENTS.md#codebase-map).\n\n" +
    "## PaymentHistory walkthrough\n\n" +
    `The exercise requires a separate full fixture. Missing features: ${missing.join(", ")}. ` +
    "Do not mount a route or run the generator in this project. From a separate workspace, choose an unused directory and run\n\n" +
    `\`\`\`sh\nnpx create-ridhuan-backend payment-lab --template ${answers.templateId} --database ${databaseProvider} --preset full\n\`\`\`\n\n` +
    "Follow docs/GUIDEBOOK.md inside payment-lab using an isolated database and synthetic records.\n\n" +
    "## Verification\n\n" +
    `Check /health, /live and /ready. ${access} ` +
    "Test ownership with two different users in the full fixture. Never use one migration history for both PostgreSQL and MySQL.\n\n" +
    "## Operations\n\n" +
    "Stop the application before changing its schema. Keep migrations for the active provider, verify backups and rehearse rollback on a disposable database.\n";
}

export function workerCommand(answers: ProjectAnswers, lockfilePruned: boolean): string {
  switch (answers.templateId) {
    case "springboot": return "java -jar target/app.jar --app.mode=email-worker";
    case "laravel": return "php artisan notifications:work";
    case "dotnet": {
      const runner = process.platform === "win32" ? "pwsh -File scripts/run.ps1" : "python3 scripts/run.py";
      return `${runner} run --project tools/${answers.namespace}.Worker`;
    }
    case "golang": return "go run ./cmd/worker";
    case "fastapi": return lockfilePruned ? "uv run backend worker" : "uv run --locked backend worker";
    case "express-typescript":
    case "nestjs": return "npm run worker";
  }
}

export const startWorker = "docker compose --profile background up --build -d --wait worker";

export function nextSteps(
  answers: ProjectAnswers,
  noInstall: boolean,
  lockfilePruned = false,
): string[] {
  const descriptor = templateRegistry[answers.templateId];
  const hasAuth = answers.features.includes("auth");
  const hasEmailWorker = answers.features.includes("email-worker");
  const uvRun = lockfilePruned ? "uv run" : "uv run --locked";
  const steps = [`cd "${answers.projectName}${answers.frontend ? "/backend" : ""}"`];
  if (answers.mode === "docker") {
    if (answers.templateId === "springboot")
      steps.push("docker compose build app", "docker compose up -d --wait");
    else steps.push("docker compose up --build -d --wait");
    if (hasEmailWorker && answers.deployment === "api-worker") steps.push(startWorker);
    if (hasAuth) {
      steps.push(
        answers.templateId === "springboot" || answers.templateId === "laravel"
          ? "docker compose --profile seed run --rm seeder"
          : answers.templateId === "dotnet"
            ? "docker compose --profile seed run --rm seeder"
            : answers.templateId === "golang"
              ? "docker compose run --rm --entrypoint seed app"
              : answers.templateId === "nestjs"
                ? "docker compose exec app npm run seed"
                : answers.templateId === "fastapi"
                  ? "docker compose exec app backend seed"
                  : "docker compose exec app npm run seed:prod",
      );
    }
  } else {
    if (noInstall) {
      let installArgs: readonly string[] = [...descriptor.install.args];
      if (lockfilePruned) {
        if (descriptor.install.command === "npm" && installArgs[0] === "ci") {
          installArgs = ["install", ...installArgs.slice(1)];
        } else if (descriptor.install.command === "uv") {
          installArgs = installArgs.filter((arg) => arg !== "--locked" && arg !== "--frozen");
        }
      }
      steps.push(
        `${descriptor.install.command === "mvnw" ? (process.platform === "win32" ? ".\\mvnw.cmd" : "./mvnw") : descriptor.install.command} ${installArgs.map((argument) => (answers.templateId === "springboot" && argument.startsWith("-D") ? '"' + argument + '"' : argument)).join(" ")}${answers.templateId === "fastapi" ? ` --extra ${answers.databaseProvider}` : ""}`,
      );
    }
    steps.push(
      `# Provide ${answers.databaseProvider} ${answers.dbHost}:${answers.dbPort} and create database ${answers.dbName} first.`,
    );
    if (answers.templateId === "springboot") {
      steps.push(
        `${process.platform === "win32" ? ".\\mvnw.cmd" : "./mvnw"} -B "-Dmaven.test.skip=true" package`,
        "java -jar target/app.jar --app.mode=migrate",
        ...(hasAuth ? ["java -jar target/app.jar --app.mode=seed"] : []),
        "java -jar target/app.jar --app.mode=http",
      );
    } else if (answers.templateId === "laravel") {
      steps.push(
        "php artisan backend:migrate --force",
        ...(hasAuth ? ["php artisan backend:seed"] : []),
        // A stream occupies one worker, and PHP cannot start more than one on Windows.
        ...(answers.features.includes("notifications") && process.platform !== "win32"
          ? ["export PHP_CLI_SERVER_WORKERS=6", "php artisan serve --no-reload --host=127.0.0.1 --port=" + answers.appPort]
          : ["php artisan serve --host=127.0.0.1 --port=" + answers.appPort]),
      );
    } else if (answers.templateId === "dotnet") {
      const loader =
        process.platform === "win32"
          ? "pwsh -File scripts/run.ps1"
          : "python3 scripts/run.py";
      steps.push(
        `${loader} run --project tools/${answers.namespace}.Migrator`,
        `${loader} build -c Release --no-restore`,
        ...(hasAuth ? [`${loader} run --project tools/${answers.namespace}.Seeder`] : []),
        loader,
      );
    } else if (answers.templateId === "golang")
      steps.push(
        process.platform === "win32"
          ? '$env:GOWORK = "off"'
          : "export GOWORK=off",
        "go run ./cmd/migrate",
        ...(hasAuth ? ["go run ./cmd/seed"] : []),
        "go run ./cmd/api",
      );
    else if (answers.templateId === "fastapi")
      steps.push(
        `${uvRun} backend migrate`,
        ...(hasAuth ? [`${uvRun} backend seed`] : []),
        `${uvRun} backend serve`,
      );
    else
      steps.push(
        "npm run prisma:migrate:deploy",
        "npm run build",
        ...(hasAuth ? ["npm run seed"] : []),
        "npm start",
      );
  }
  steps.push(
    `# API: http://localhost:${answers.appPort}; readiness: /ready; API docs: /docs`,
    "# Fresh bootstrap credentials are in .env; never commit this file.",
  );
  // These Compose stacks run the API in production mode, where /docs is off by default.
  if (
    answers.mode === "docker" &&
    ["express-typescript", "nestjs", "dotnet", "fastapi"].includes(
      answers.templateId,
    )
  )
    steps.push(
      `# Compose runs in production mode: /docs stays off unless ${answers.templateId === "dotnet" ? "Docs__Enabled" : "DOCS_ENABLED"}=true is set in .env.`,
    );
  if (answers.mode === "manual" && hasEmailWorker) {
    steps.push(
      "# In a separate terminal, run the SMTP outbox worker (SMTP disabled => no-op):",
    );
    steps.push(workerCommand(answers, lockfilePruned));
  }
  if (answers.deployment) {
    steps.push("# Deployment plan: DEPLOYMENT.md");
  }
  return steps;
}
export function gettingStarted(
  answers: ProjectAnswers,
  manifest: TemplateManifest,
  lockfilePruned = false,
): string {
  const manual = nextSteps({ ...answers, mode: "manual" }, true, lockfilePruned)
    .slice(1)
    .join("\n");
  const docker = nextSteps({ ...answers, mode: "docker" }, true, lockfilePruned)
    .slice(1)
    .join("\n");
  const descriptor = templateRegistry[answers.templateId];
  const localS3 = answers.features.includes("uploads") && usesLocalStorage(answers);
  const revision = manifest.source.commit ?? "uncommitted development source";
  const featureSummary = answers.features.length > 0 ? answers.features.join(", ") : "core only";
  return (
    `# ${answers.projectName}\n\n${descriptor.label}; ${answers.databaseProvider}; features: \`${featureSummary}\`; template source revision \`${revision}\`${manifest.source.dirty ? " (development snapshot)" : ""}.\n\n` +
    (answers.deployment ? `Deployment: [${answers.deployment}](DEPLOYMENT.md).\n\n` : "") +
    `Runtime requirements: ${Object.entries(manifest.requirements)
      .map(([key, value]) => `${key} ${value}`)
      .join(", ")}.\n\n` +
    `Setup choices are in the ignored .env. Restart/redeploy after changing them. Bootstrap passwords were generated; inspect .env locally.\n\n` +
    `See the [developer guide](docs/GUIDEBOOK.md) for the PaymentHistory exercise and the [codebase map](AGENTS.md#codebase-map) for reusable helpers. Check the exercise prerequisites against the features listed above.\n\n` +
    `## Manual\n\nProvide ${answers.databaseProvider} and the enabled Redis/S3 services first. Use an empty database owned by this application.\n\n\`\`\`sh\n${manual}\n\`\`\`\n\n` +
    `On Windows use pwsh -File scripts/run.ps1 for .NET; on Linux/macOS use python3 scripts/run.py. Go projects inside an unrelated workspace can run with GOWORK=off set in the current terminal.\n\n` +
    `## Docker Compose\n\nDocker Engine and Compose v2 are required; host Node/Go/.NET/Python/Java/PHP build tools are optional. Redis/S3 development profiles follow COMPOSE_PROFILES.\n\n\`\`\`sh\n${docker}\n\`\`\`\n\n` +
    `For a host API with container dependencies, run docker compose up -d ${answers.databaseProvider === "mysql" ? "mysql" : "postgres"}${answers.enableRedis ? " redis" : ""}${localS3 ? (descriptor.storageHost.startsWith("minio") ? " minio-init" : " s3mock") : ""}. Host connection settings are separate from container URLs.\n\n` +
    `Migrations run once before new replicas; seed stays explicit. ${answers.features.includes("email-worker") ? "Compose includes a separate worker; SMTP disabled makes it a no-op. SMTP delivery is at least once: a crash after acceptance may deliver the same email again." : "This selection omits the email worker."}\n\n` +
    `Cleanup is a separate scheduled command, dry-run by default. Read docs/HARDENING-UPGRADE.md for cleanup commands, retention, refresh session idle/absolute lifetimes, SSE cursors, worker lease/retry configuration and optional telemetry. No cleanup runs during HTTP startup.\n\n` +
    `Local/S3 upload, Redis rate limiting/cache and SMTP configuration follow README.md and .env.example. /live checks HTTP; /ready checks required dependencies.\n`
  );
}
