import type { Express, RequestHandler } from "express";
// @feature:auth:start
import {
  requireActiveUser,
  verifyAccessToken,
} from "../auth/auth.middleware.js";
// @feature:auth:end
// @feature:rbac:start
import { requirePermission } from "../auth/rbac.middleware.js";
// @feature:rbac:end
import { validate } from "../middleware/validate.middleware.js";
import { rateLimiter } from "../middleware/rate-limit.middleware.js";
import {
  endpointPolicy,
  endpointRegistry,
  isEndpointId,
  type EndpointId,
} from "./endpoint-registry.js";
import { env } from "../../config/env.js";
// @feature:audit:start
import { logger } from "../logger/logger.js";
import { currentEndpoint } from "./endpoint-context.js";
import { auditLogRepository } from "../audit/audit-log.repository.js";
// @feature:audit:end
import { runWithEndpoint } from "./endpoint-context.js";
// @feature:otel:start
import { httpTrace } from "../observability/telemetry.js";
// @feature:otel:end

const mounted = new Set<EndpointId>();

export function mountEndpoint(
  app: Express,
  id: EndpointId,
  handler: RequestHandler,
  extra: RequestHandler[] = [],
): void {
  if (mounted.has(id)) throw new Error(`Endpoint mounted twice: ${id}`);
  const policy = endpointPolicy(id);
  // @feature:uploads:start
  if (!env.UPLOAD_ENABLED && policy.module === "upload") return;
  // @feature:uploads:end
  const before: RequestHandler[] = [
    // @feature:otel:start
    (req, res, next) => httpTrace(() => id, req, res, next),
    // @feature:otel:end
    (_req, _res, next) => {
      runWithEndpoint(id, next);
    },
  ];
  if (policy.access.kind === "public") {
    before.push(rateLimiter(policy.rateLimit));
  }
  // @feature:auth:start
  else {
    // Verify the token without the database, throttle per user, then load the user.
    // One quota per request: authenticated traffic is not charged to the shared IP bucket.
    before.push(
      verifyAccessToken,
      rateLimiter(policy.rateLimit),
      requireActiveUser,
    );
    // @feature:rbac:start
    if (policy.access.permission)
      before.push(requirePermission(policy.access.permission));
    // @feature:rbac:end
  }
  // @feature:auth:end
  before.push(
    validate({
      ...(policy.body ? { body: policy.body } : {}),
      ...(policy.query ? { query: policy.query } : {}),
      ...(policy.params ? { params: policy.params } : {}),
    }),
  );
  const endpointHandlers: RequestHandler[] = [handler];
  // @feature:audit:start
  endpointHandlers.splice(0, 1, async (req, res, next) => {
    let failed = false;
    await handler(req, res, (err?: unknown) => {
      if (err) failed = true;
      next(err);
    });
    const context = currentEndpoint();
    if (
      context &&
      !failed &&
      policy.audit === "optional" &&
      !context.auditWritten &&
      policy.method === "GET" &&
      res.statusCode < 400
    ) {
      const actor: { id: string | null } = { id: null };
      // @feature:auth:start
      actor.id = req.user?.id ?? null;
      // @feature:auth:end
      context.pendingAudits.push(() =>
        auditLogRepository.create({
          action: "READ",
          module: policy.module,
          entityId:
            typeof req.params["id"] === "string" ? req.params["id"] : null,
          userId: actor.id,
          requestId: req.requestId,
          endpointId: id,
        }),
      );
      context.auditWritten = true;
    }
    const pending = context?.pendingAudits ?? [];
    for (const write of pending) {
      try {
        await write();
      } catch (err) {
        logger.error(
          {
            errorType: err instanceof Error ? err.name : "unknown",
            endpointId: id,
          },
          "Optional audit write failed",
        );
      }
    }
  });
  // @feature:audit:end
  const middleware = [...before, ...extra, ...endpointHandlers];
  switch (policy.method) {
    case "GET":
      app.get(policy.path, ...middleware);
      break;
    case "POST":
      app.post(policy.path, ...middleware);
      break;
    case "PATCH":
      app.patch(policy.path, ...middleware);
      break;
    case "DELETE":
      app.delete(policy.path, ...middleware);
      break;
  }
  mounted.add(id);
}

export function assertEndpointCoverage(): void {
  const methodPaths = new Set<string>();
  for (const id of Object.keys(endpointRegistry)) {
    if (!isEndpointId(id)) continue;
    if (
      !mounted.has(id) &&
      // @feature:uploads:start
      !(id.startsWith("upload.") && !env.UPLOAD_ENABLED) &&
      // @feature:uploads:end
      !(id.startsWith("docs.") && !env.DOCS_ENABLED)
    ) {
      throw new Error(`Endpoint is not mounted: ${id}`);
    }
    if (!mounted.has(id)) continue;
    const policy = endpointPolicy(id);
    const signature = `${policy.method} ${policy.path}`;
    if (methodPaths.has(signature))
      throw new Error(`Duplicate endpoint route: ${signature}`);
    methodPaths.add(signature);
  }
}
