import type { Request, Response, NextFunction } from "express";
import { HttpError } from "../errors/http-error.js";
import { logger } from "../logger/logger.js";
// @feature:uploads:start
import multer from "multer";
// @feature:uploads:end
import { Prisma } from "@prisma/client";
import { currentEndpoint } from "../http/endpoint-context.js";

// Expected Prisma failures that describe the request, not a server bug.
const prismaClientErrors: Record<string, { status: number; message: string }> =
  {
    P2002: { status: 409, message: "Resource already exists" },
    P2003: { status: 409, message: "Resource is referenced or missing" },
    P2025: { status: 404, message: "Resource not found" },
  };

// The database cannot be reached or has no free connection. Retrying later can help.
const databaseOutageCodes = new Set([
  "P1001",
  "P1002",
  "P1008",
  "P1017",
  "P2024",
]);

function isDatabaseOutage(err: unknown): boolean {
  return (
    err instanceof Prisma.PrismaClientInitializationError ||
    (err instanceof Prisma.PrismaClientKnownRequestError &&
      databaseOutageCodes.has(err.code))
  );
}

function isBodyParserError(
  err: unknown,
): err is Error & { status: number; type: string } {
  return (
    typeof err === "object" &&
    err !== null &&
    "type" in err &&
    typeof err.type === "string" &&
    "status" in err &&
    typeof err.status === "number" &&
    err.status >= 400 &&
    err.status < 500
  );
}

export function errorMiddleware(
  err: Error,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  const requestId = req.requestId;

  // @feature:uploads:start
  if (err instanceof multer.MulterError) {
    const statusCode = err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
    res
      .status(statusCode)
      .json({ success: false, message: err.message, errors: [] });
    return;
  }
  // @feature:uploads:end

  if (err instanceof HttpError) {
    logger.warn({
      requestId,
      statusCode: err.statusCode,
      endpointId: currentEndpoint()?.endpointId ?? "unregistered",
      method: req.method,
    });

    // RFC 9110 requires a challenge on every 401.
    if (err.statusCode === 401) res.setHeader("WWW-Authenticate", "Bearer");
    res.status(err.statusCode).json({
      success: false,
      message: err.message,
      errors: err.errors,
    });
    return;
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    const mapped = prismaClientErrors[err.code];
    if (mapped) {
      logger.warn(
        {
          requestId,
          code: err.code,
          endpointId: currentEndpoint()?.endpointId ?? "unregistered",
          method: req.method,
        },
        mapped.message,
      );
      res
        .status(mapped.status)
        .json({ success: false, message: mapped.message, errors: [] });
      return;
    }
  }

  if (isBodyParserError(err)) {
    const message =
      err.status === 413 ? "Request body too large" : "Malformed request body";
    res.status(err.status).json({ success: false, message, errors: [] });
    return;
  }

  logger.error(
    {
      err,
      requestId,
      errorType: err.name,
      endpointId: currentEndpoint()?.endpointId ?? "unregistered",
      method: req.method,
    },
    "Unhandled server error",
  );

  const outage = isDatabaseOutage(err);
  res.status(outage ? 503 : 500).json({
    success: false,
    message: outage ? "Service unavailable" : "Internal Server Error",
    errors: [],
  });
}
