import express from "express";
import helmet from "helmet";
import cors from "cors";
import { configureZodLocale } from "./core/validation/zod-error-map.js";
import { requestIdMiddleware } from "./core/middleware/request-id.middleware.js";
import { accessLogMiddleware } from "./core/middleware/access-log.middleware.js";
import { HttpError } from "./core/errors/http-error.js";
import { errorMiddleware } from "./core/middleware/error.middleware.js";
import { setupSwagger } from "./docs/swagger.js";
import {
  mountEndpoint,
  assertEndpointCoverage,
} from "./core/http/mount-endpoint.js";
// @feature:auth:start
import { registerAuthRoutes } from "./modules/auth/auth.routes.js";
import { registerUserRoutes } from "./modules/user/user.routes.js";
// @feature:auth:end
// @feature:rbac:start
import { registerRoleRoutes } from "./modules/roles/role.routes.js";
import { registerPermissionRoutes } from "./modules/permissions/permission.routes.js";
// @feature:rbac:end
// @feature:uploads:start
import { registerUploadRoutes } from "./modules/upload/upload.routes.js";
// @feature:uploads:end
// @feature:notifications:start
import { registerNotificationRoutes } from "./modules/notifications/notification.routes.js";
// @feature:notifications:end
import { env } from "./config/env.js";
import { sendSuccess } from "./utils/response.js";
import { readinessHandler } from "./core/http/health.js";

// Configure Zod to return Bahasa Indonesia validation messages globally.
configureZodLocale();

const app = express();

app.set("trust proxy", env.TRUST_PROXY_HOPS);
app.use(helmet());
const allowedOrigins = new Set(
  env.CORS_ORIGINS.length
    ? env.CORS_ORIGINS
    : ["http://localhost:5173", "http://localhost:3000"],
);
const exposedHeaders = ["X-Request-ID"];
// @feature:notifications:start
exposedHeaders.push("X-Next-Cursor");
// @feature:notifications:end
app.use(
  cors({
    origin: (origin, callback) =>
      callback(null, origin === undefined || allowedOrigins.has(origin)),
    // @feature:auth:start
    // Cookie mode sends the refresh cookie cross-origin, which needs credentialed CORS
    // with the exact origin allowlist above (never a wildcard).
    credentials: env.REFRESH_TOKEN_TRANSPORT === "cookie",
    // @feature:auth:end
    exposedHeaders,
  }),
);
// The request ID and access log come first, so a rejected body is traceable too.
app.use(requestIdMiddleware);
app.use(accessLogMiddleware);
app.use(express.json());

setupSwagger(app);

mountEndpoint(app, "health.get", (_req, res) => {
  sendSuccess(res, { data: { status: "ok" } });
});
mountEndpoint(app, "live.get", (_req, res) => {
  sendSuccess(res, { data: { status: "ok" } });
});
mountEndpoint(app, "ready.get", readinessHandler);

// @feature:auth:start
registerAuthRoutes(app);
registerUserRoutes(app);
// @feature:auth:end
// @feature:rbac:start
registerRoleRoutes(app);
registerPermissionRoutes(app);
// @feature:rbac:end
// @feature:uploads:start
registerUploadRoutes(app);
// @feature:uploads:end
// @feature:notifications:start
registerNotificationRoutes(app);
// @feature:notifications:end
assertEndpointCoverage();

// Unknown routes return the JSON envelope instead of the Express HTML page.
app.use((_req, _res, next) => {
  next(HttpError.notFound());
});
app.use(errorMiddleware);

export { app };
