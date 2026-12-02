import { PrismaClient } from "@prisma/client";
import { createDatabaseAdapter } from "./database-adapter.js";
import { env } from "./env.js";
import { logger } from "../core/logger/logger.js";
// @feature:otel:start
import {
  databaseDuration,
  shutdownTelemetry,
} from "../core/observability/telemetry.js";
// @feature:otel:end

const adapter = createDatabaseAdapter(env.DATABASE_URL, env.DB_PROVIDER);

export const prisma = new PrismaClient({
  adapter,
  log: [
    { emit: "event", level: "query" },
    { emit: "event", level: "error" },
  ],
});

prisma.$on("query", (e) => {
  // @feature:otel:start
  databaseDuration(e.duration);
  // @feature:otel:end
  logger.debug({ duration: e.duration }, "Database operation completed");
});

prisma.$on("error", () => {
  logger.error("Database operation failed");
});

export async function disconnectPrisma(): Promise<void> {
  await prisma.$disconnect();
  // @feature:otel:start
  await shutdownTelemetry();
  // @feature:otel:end
  logger.info("Prisma disconnected");
}
