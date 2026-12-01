import pino, { type LoggerOptions } from "pino";
import { env } from "../../config/env.js";
import { traceFields } from "../observability/telemetry.js";

const options: LoggerOptions = {
  level: env.NODE_ENV === "production" ? "info" : "debug",
  formatters: {
    level(label) {
      return { level: label };
    },
  },
  timestamp: pino.stdTimeFunctions.isoTime,
  mixin: traceFields,
  redact: [
    "req.headers.authorization",
    "req.headers.cookie",
    'res.headers["set-cookie"]',
    "authorization",
    "cookie",
    "set-cookie",
    "token",
    "refreshToken",
    "password",
    "secret",
    "apiKey",
    "otp",
    "tokenHash",
    "smtp.password",
    "*.password",
    "*.token",
    "*.refreshToken",
    "*.secret",
    "*.cookie",
    "*.apiKey",
    "*.otp",
    "*.authorization",
  ],
};

let usePretty = env.NODE_ENV !== "production";
if (process.env["IS_DOCKER"] === "true") {
  usePretty = false;
}

if (usePretty) {
  options.transport = { target: "pino-pretty", options: { colorize: true } };
}

export const logger = pino(options);
