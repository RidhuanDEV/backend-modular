import { addModule } from "./module.js";
import { randomBytes } from "node:crypto";
import { lstatSync, realpathSync } from "node:fs";
import { checkTarget, request, preview, portable, saveConfig } from "./planning.js";
import { verifySnapshot } from "./scaffold/files.js";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve, join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { isIP } from "node:net";
import passwordPrompt from "@inquirer/password";
import {
  parseCliArgs,
  parsePort,
  validateProjectName,
  validateGoModule,
  helpText,
} from "./arguments.js";
import { selectPrompt } from "./prompts/select.js";
import { multiSelectPrompt } from "./prompts/multiselect.js";
import { textPrompt as promptText } from "./prompts/text.js";
import { verifyDatabaseConnection } from "./prompts/db-check.js";
import {
  ALL_FEATURES,
  FEATURE_CATALOG,
  FEATURE_PRESETS,
  featureCapabilities,
  readFeatureManifest,
  resolveFeatures,
} from "./features.js";
import { validateDeployment, writeDeployment } from "./deployment.js";
import { frontends } from "./frontends.mjs";
import { frontendSteps, installFrontend, pairedProject, scaffoldFrontend, useRefreshCookie } from "./scaffold/frontend.js";
import { scaffoldRust } from "./scaffold/rust.js";
import { applyFeaturePruning } from "./scaffold/prune.js";
import { dedicatedFrameworks, defaultFramework } from "./frameworks.mjs";
import { scaffoldAdapters } from "./scaffold/adapters.js";
import { defaultJavaPackage, validateJavaPackage } from "./scaffold/springboot.js";
import { objectRecord, readManifest, templateRegistry } from "./templates.js";
import { command, preflight, installDependencies } from "./process.js";
import { gettingStarted, nextSteps, projectGuide } from "./instructions.js";
import { serializeEnvValue } from "./scaffold/env.js";
import type {
  DatabaseProvider,
  FrontendId,
  FeatureId,
  FeaturePreset,
  PromptOption,
  ProjectAnswers,
  SetupMode,
  UploadStorageType,
  TemplateId,
} from "./types.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
async function secret(
  label: string,
  supplied: string | undefined,
  auto: boolean,
): Promise<string> {
  if (supplied !== undefined && supplied.length > 0) return supplied;
  if (auto) return randomBytes(24).toString("base64url");
  const entered = await passwordPrompt({
    message: `${label} (empty generates a new secret)`,
    mask: "*",
  });
  return entered || randomBytes(24).toString("base64url");
}
function parseS3EndpointUrl(endpoint: string, label = "S3 endpoint"): URL {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    throw new Error(`${label} must be a valid HTTP(S) URL without credentials`);
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password
  ) {
    throw new Error(`${label} must be an HTTP(S) URL without credentials`);
  }
  return url;
}
function validateAnswers(answers: ProjectAnswers): void {
  if (
    answers.databaseProvider === "mysql" &&
    answers.dbUser.toLowerCase() === "root"
  )
    throw new Error(
      "Use a dedicated MySQL application user; root is reserved for database administration.",
    );
  const databaseMaximum = answers.databaseProvider === "mysql" ? 64 : 63;
  const usernameMaximum = answers.databaseProvider === "mysql" ? 32 : 63;
  if (
    !/^[a-z_][a-z0-9_]*$/.test(answers.dbName) ||
    answers.dbName.length > databaseMaximum
  )
    throw new Error(
      `${answers.databaseProvider} database name must be an ASCII SQL identifier (maximum ${databaseMaximum} characters)`,
    );
  if (
    !/^[A-Za-z_][A-Za-z0-9_]*$/.test(answers.dbUser) ||
    answers.dbUser.length > usernameMaximum
  )
    throw new Error(
      `${answers.databaseProvider} username must be an ASCII SQL identifier (maximum ${usernameMaximum} characters)`,
    );
  if (
    !isIP(answers.dbHost) &&
    !/^(?=.{1,253}$)[A-Za-z0-9]+(?:[A-Za-z0-9.-]*[A-Za-z0-9])?$/.test(
      answers.dbHost,
    )
  )
    throw new Error("Invalid database host");
  parseS3EndpointUrl(answers.s3Endpoint, "S3 endpoint");
  parseS3EndpointUrl(answers.s3DockerEndpoint, "S3 Docker endpoint");
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(answers.s3Bucket))
    throw new Error("Invalid S3 bucket name");
  if (
    !answers.dbPassword ||
    (answers.uploadStorage === "s3" &&
      (!answers.s3AccessKey || !answers.s3SecretKey || !answers.s3Region))
  )
    throw new Error(
      "Database password and enabled S3 credentials must not be empty",
    );
  for (const value of Object.values(answers))
    if (typeof value === "string") serializeEnvValue(value);
  if (answers.goModulePath) validateGoModule(answers.goModulePath);
}

function chooseFrontend(): Promise<FrontendId | undefined> {
  return selectPrompt<FrontendId | undefined>("Frontend", [
    { label: "None", value: undefined, hint: "API only" },
    ...Object.values(frontends).map((item) => ({ label: item.label, value: item.id, hint: item.hint })),
  ]);
}

export async function runCli(): Promise<void> {
  const argsList = process.argv.slice(2);
  if (argsList[0] === "module" && argsList[1] === "add") return addModule(argsList.slice(2));
  const plan = await request(argsList);
  const { argv, dryRun } = plan;
  const metadata: unknown = JSON.parse(
    await readFile(join(root, "package.json"), "utf8"),
  );
  const version = objectRecord(metadata, "package metadata").version;
  if (typeof version !== "string") throw new Error("Missing CLI version");
  if (argv.includes("--experimental")) return scaffoldRust(root, plan, version);
  const args = parseCliArgs(argv);
  const textPrompt = (question: string, fallback: string, auto: boolean) =>
    dryRun || (auto && plan.save) ? Promise.resolve(fallback) : promptText(question, fallback, auto);
  if (args.help) {
    process.stdout.write(helpText);
    return;
  }
  if (args.version) {
    process.stdout.write(`${version}\n`);
    return;
  }
  const automatic = args.yes || !process.stdin.isTTY;
  if (!dryRun) process.stdout.write(`\ncreate-ridhuan-backend v${version}\n\n`);
  const template =
    args.template ??
    (automatic
      ? defaultFramework
      : await selectPrompt<TemplateId | keyof typeof dedicatedFrameworks>(
          "Backend framework",
          [...Object.values(templateRegistry), ...Object.values(dedicatedFrameworks)].map((item) => ({
            label: item.label,
            value: item.id,
            hint: item.hint,
          })),
        ));
  if (template === "rust") {
    const flags = [...argv];
    if (!args.template) flags.push("--template", template);
    if (!args.projectName) flags.unshift(await textPrompt("Project folder", "rust-api", automatic));
    if (!automatic && !dryRun) {
      if (!args.database) flags.push("--database", await selectPrompt("Database engine",
        dedicatedFrameworks.rust.providers.map(value => ({ label: value, value }))));
      if (!args.preset && !args.features) flags.push("--preset", await selectPrompt("Feature preset",
        ["minimal", "auth-rbac", "full"].map(value => ({ label: value, value }))));
      if (!args.mode) flags.push("--mode", await selectPrompt("Setup mode",
        ["manual", "docker"].map(value => ({ label: value, value }))));
      if (!args.frontend && !args.noFrontend) {
        const choice = await chooseFrontend();
        if (choice) flags.push("--frontend", choice);
      }
    }
    return scaffoldRust(root, { ...plan, argv: flags }, version);
  }
  const frontend =
    args.frontend ??
    (automatic || args.noFrontend
      ? undefined
      : await chooseFrontend());
  const descriptor = templateRegistry[template];
  const source = join(root, "templates", template);
  const manifest = await readManifest(source, template);
  const featureManifest = await readFeatureManifest(source);
  const supportedProviders: readonly DatabaseProvider[] = descriptor.providers;
  const providers = manifest.databaseProviders.filter(db => supportedProviders.includes(db));
  const preferred = providers[0];
  if (!preferred) throw new Error("No compatible database provider for " + descriptor.label);
  const databaseProvider: DatabaseProvider =
    args.database ??
    (automatic
      ? preferred
      : await selectPrompt<DatabaseProvider>("Database engine", providers.map(value => ({
          label: value === "mysql" ? "MySQL 8.4 LTS" : "PostgreSQL",
          value,
          ...(value === preferred ? { hint: "Default" } : {}),
        }))));
  const databaseLabel = databaseProvider === "mysql" ? "MySQL" : "PostgreSQL";
  if (!providers.includes(databaseProvider))
    throw new Error(
      `${descriptor.label} snapshot does not support ${databaseProvider}.`,
    );
  let selectedFeatures: readonly FeatureId[] = ALL_FEATURES;
  let explicitCustomFeatures = false;
  if (featureManifest === undefined) {
    if (
      args.features !== undefined ||
      (args.preset !== undefined && args.preset !== "full")
    ) {
      throw new Error(
        `${descriptor.label} snapshot is missing template-features.json and cannot prune dynamic features.`,
      );
    }
  } else {
    const { features, presets } = featureCapabilities(featureManifest);
    let requested: FeatureId[];
    if (args.features !== undefined) {
      requested = [...args.features];
      explicitCustomFeatures = true;
    } else if (args.preset !== undefined) {
      if (!presets.includes(args.preset))
        throw new Error(descriptor.label + " does not support preset " + args.preset);
      requested = [...FEATURE_PRESETS[args.preset]];
    } else if (automatic) {
      requested = features;
    } else {
      const choices: PromptOption<FeaturePreset | "custom">[] = [
        {
          label: "Auth + RBAC",
          value: "auth-rbac",
          hint: "Recommended — JWT/refresh auth, users, roles & permissions",
        },
        {
          label: "Minimal API",
          value: "minimal",
          hint: "Health, OpenAPI docs, DB migrations & structured logging only",
        },
        {
          label: "Full Enterprise Suite",
          value: "full",
          hint: "Auth, RBAC, audit, Redis, uploads, notifications, email worker & OTel",
        },
        {
          label: "Custom (Pick features...)",
          value: "custom",
          hint: "Choose any combination with automatic dependency resolution",
        },
      ];
      const profile = await selectPrompt(
        "Feature profile",
        choices.filter(({ value }) => value === "custom" ? features.length > 0 : presets.includes(value)),
      );
      if (profile === "custom") {
        explicitCustomFeatures = true;
        requested = await multiSelectPrompt<FeatureId>(
          "Select backend features",
          FEATURE_CATALOG.filter(item => features.includes(item.id)).map((item) => ({
            label: item.label,
            value: item.id,
            hint: item.hint,
          })),
          FEATURE_PRESETS["auth-rbac"].filter(id => features.includes(id)),
        );
      } else {
        requested = [...FEATURE_PRESETS[profile]];
      }
    }
    if (args.redis === true && !requested.includes("redis")) {
      requested.push("redis");
    }
    if (args.storage === "s3" && !requested.includes("uploads")) {
      requested.push("uploads");
    }
    if (frontend && !requested.includes("rbac")) {
      requested.push("rbac");
      if (!dryRun) process.stdout.write("Added auth and rbac, which the frontend needs\n");
    }
    const resolved = resolveFeatures(requested, featureManifest);
    selectedFeatures = resolved.features;
    if (!dryRun && resolved.autoAdded.length > 0) {
      process.stdout.write(
        `Auto-enabled required features: ${resolved.autoAdded.join(", ")}\n`,
      );
    }
  }
  validateDeployment(args.deployment, selectedFeatures);
  const hasRedisFeature = selectedFeatures.includes("redis");
  const hasUploadsFeature = selectedFeatures.includes("uploads");
  const mode: SetupMode =
    args.mode ??
    (automatic
      ? "manual"
      : await selectPrompt<SetupMode>("Setup mode", [
          {
            label: "Manual",
            value: "manual",
            hint: "Install dependencies using host tools",
          },
          {
            label: "Docker",
            value: "docker",
            hint: "Build and run with Compose",
          },
        ]));
  const projectName =
    args.projectName ??
    (await textPrompt(
      "Project folder",
      template === "dotnet" ? "MyBackend" : "my-backend",
      automatic,
    ));
  validateProjectName(projectName);
  const projectDirectory = resolve(realpathSync(process.cwd()), projectName);
  const targetDirectory = frontend ? join(projectDirectory, "backend") : projectDirectory;
  if (!dryRun) checkTarget(projectDirectory, plan.regenerate);
  const appPort =
    args.port ??
    parsePort(
      await textPrompt("HTTP port", String(descriptor.defaultPort), automatic),
      "HTTP port",
    );
  const dbHost =
    args.dbHost ??
    (await textPrompt(
      `${databaseLabel} host for manual startup`,
      "127.0.0.1",
      automatic,
    ));
  const dbPort =
    args.dbPort ??
    parsePort(
      await textPrompt(
        `${databaseLabel} host port`,
        String(databaseProvider === "mysql" ? 3306 : descriptor.dbPort),
        automatic,
      ),
      "Database port",
    );
  const slug = projectName
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/-+$/, "");
  const dbDefault = slug.replace(/-/g, "_");
  const dbName =
    args.dbName ??
    (await textPrompt(
      `${databaseLabel} database`,
      /^\d/.test(dbDefault) ? `app_${dbDefault}` : dbDefault,
      automatic,
    ));
  const dbUser =
    args.dbUser ??
    (await textPrompt(
      `${databaseLabel} username`,
      "backend",
      automatic,
    ));
  const dbPassword = await secret(
    `${databaseLabel} password`,
    process.env.RIDHUAN_DB_PASSWORD,
    automatic,
  );
  const enableRedis = !hasRedisFeature
    ? false
    : (args.redis ??
      (explicitCustomFeatures
        ? true
        : automatic
          ? false
          : await selectPrompt<boolean>("Redis cache and shared rate limiter", [
              { label: "Disabled", value: false },
              { label: "Enabled", value: true },
            ])));
  const uploadStorage: UploadStorageType = !hasUploadsFeature
    ? "local"
    : (args.storage ??
      (automatic
        ? "local"
        : await selectPrompt<UploadStorageType>("Upload storage", [
            { label: "Local files", value: "local" },
            { label: "S3 compatible", value: "s3" },
          ])));
  const s3Endpoint =
    args.s3Endpoint ??
    (uploadStorage === "s3"
      ? await textPrompt(
          "S3 endpoint for manual startup",
          `http://127.0.0.1:${descriptor.storagePort}`,
          automatic,
        )
      : `http://127.0.0.1:${descriptor.storagePort}`);
  const selectedS3 = parseS3EndpointUrl(s3Endpoint, "S3 endpoint");
  const isDefaultFixture =
    selectedS3.protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(selectedS3.hostname) &&
    selectedS3.port === String(descriptor.storagePort) &&
    selectedS3.pathname === "/" &&
    !selectedS3.search &&
    !selectedS3.hash;
  const s3DockerDefault = isDefaultFixture
    ? `http://${descriptor.storageHost}`
    : s3Endpoint;
  const s3DockerEndpoint =
    args.s3DockerEndpoint ??
    (await textPrompt(
      "S3 endpoint inside Compose",
      s3DockerDefault,
      automatic || uploadStorage !== "s3",
    ));
  const namespaceParts = projectName
    .split(/[.-]/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1));
  const namespace = namespaceParts.join("");
  const answers: ProjectAnswers = {
    ...(args.deployment ? { deployment: args.deployment } : {}),
    ...(frontend ? { frontend } : {}),
    databaseProvider,
    targetDirectory,
    projectName,
    packageName: slug,
    javaPackage: args.javaPackage ?? defaultJavaPackage(projectName),
    namespace: /^\d/.test(namespace) ? `App${namespace}` : namespace,
    deploymentName: `${slug.slice(0, 48)}-${randomBytes(4).toString("hex")}`,
    templateId: template,
    features: selectedFeatures,
    mode,
    appPort,
    dbHost,
    dbPort,
    dbName,
    dbUser,
    dbPassword,
    enableRedis,
    uploadStorage,
    s3Endpoint,
    s3DockerEndpoint,
    s3Region:
      args.s3Region ??
      (await textPrompt(
        "S3 region",
        "us-east-1",
        automatic || uploadStorage !== "s3",
      )),
    s3Bucket:
      args.s3Bucket ??
      (await textPrompt(
        "S3 bucket",
        "uploads",
        automatic || uploadStorage !== "s3",
      )),
    s3AccessKey:
      args.s3AccessKey ??
      (automatic || uploadStorage !== "s3"
        ? randomBytes(16).toString("hex")
        : await textPrompt("S3 access key", randomBytes(16).toString("hex"), false)),
    s3SecretKey: await secret(
      "S3 secret key",
      process.env.RIDHUAN_S3_SECRET_KEY,
      automatic || uploadStorage !== "s3",
    ),
    ...(template === "golang"
      ? {
          goModulePath:
            args.goModule ??
            (await textPrompt(
              "Go module path",
              `example.com/${slug}`,
              automatic,
            )),
        }
      : {}),
  };
  validateAnswers(answers);
  if (template === "springboot") validateJavaPackage(answers.javaPackage);
  else if (args.javaPackage !== undefined) throw new Error("--java-package is only valid for Spring Boot");
  if (template !== "golang" && args.goModule !== undefined)
    throw new Error("--go-module is only valid for Go");
  if (dryRun) {
    await verifySnapshot(source, manifest);
    return preview(projectDirectory, plan.regenerate, portable(answers), plan.save, version, !args.noInstall && mode === "manual");
  }
  if (!args.noInstall) preflight(answers, manifest);
  if (!automatic && mode === "manual") {
    const check = await verifyDatabaseConnection(
      databaseProvider,
      dbHost,
      dbPort,
      dbUser,
      dbPassword,
      dbName,
    );
    process.stdout.write(`${check.message}\n`);
    if (check.status !== "connected") {
      const proceed = await selectPrompt<boolean>("Database is not ready", [
        {
          label: "Generate files; configure database before migration",
          value: true,
        },
        { label: "Cancel setup", value: false },
      ]);
      if (!proceed) throw new Error("Setup cancelled before creating files");
    }
  }
  process.stdout.write(
    `Creating ${projectName}; package ${answers.packageName}; namespace ${answers.namespace}\n`,
  );
  const scaffold = scaffoldAdapters[template];
  checkTarget(projectDirectory, plan.regenerate);
  if (plan.regenerate || !lstatSync(projectDirectory, { throwIfNoEntry: false })) await mkdir(projectDirectory);
  if (frontend) await mkdir(targetDirectory);
  await scaffold(source, answers);
  let lockfilePruned = false;
  if (featureManifest !== undefined) {
    const pruneResult = await applyFeaturePruning(
      targetDirectory,
      featureManifest,
      answers.features,
      answers.databaseProvider,
      {
        ...(template === "dotnet" ? { dotnetNamespace: answers.namespace } : {}),
        ...(template === "springboot" ? { javaPackage: answers.javaPackage } : {}),
      },
    );
    lockfilePruned = pruneResult.lockfilePruned;
  }
  await writeFile(
    join(targetDirectory, "GETTING-STARTED.md"),
    gettingStarted(answers, manifest, lockfilePruned),
  );
  await writeDeployment(answers, lockfilePruned);
  if (frontend) {
    await useRefreshCookie(targetDirectory);
    await scaffoldFrontend(root, projectDirectory, frontend, pairedProject(answers));
  }
  if (plan.save) await saveConfig(projectDirectory, portable(answers));
  const guidePath = join(targetDirectory, "docs", "GUIDEBOOK.md");
  await writeFile(guidePath, projectGuide(await readFile(guidePath, "utf8"), answers));
  const readmePath = join(targetDirectory, "README.md");
  await writeFile(
    readmePath,
    `> Generated project **${projectName}**: start with [GETTING-STARTED.md](GETTING-STARTED.md). API http://localhost:${appPort}.\n\n${await readFile(readmePath, "utf8")}`,
  );
  // Ignore materialization and secret creation precede Git, including when installation fails.
  const repository = command("git", ["init"], projectDirectory);
  if (repository.error || repository.status !== 0)
    process.stdout.write("Warning: git init failed; run git init in the project yourself.\n");
  if (!args.noInstall) installDependencies(answers, lockfilePruned);
  const installsFrontend = frontend !== undefined && !args.noInstall && mode === "manual";
  if (installsFrontend) installFrontend(projectDirectory);
  const steps = nextSteps(answers, args.noInstall, lockfilePruned);
  if (frontend) steps.push(...frontendSteps(!installsFrontend));
  process.stdout.write(
    `\nCreated ${projectName}. Next steps:\n${steps.join("\n")}\n`,
  );
}
