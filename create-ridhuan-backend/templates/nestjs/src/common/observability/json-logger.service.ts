import type { LoggerService, LogLevel } from "@nestjs/common";
// @feature:otel:start
import { traceFields } from "./telemetry";
// @feature:otel:end

const REDACTED = "[REDACTED]";
const SENSITIVE_KEY_PATTERN =
  /^(authorization|cookie|set-cookie|password|passwd|pass|token|refreshtoken|accesstoken|tokenhash|secret|apikey|api_key|otp|smtppassword|smtp_password|privatekey|private_key)$/i;
const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;

function sanitizeString(value: string): string {
  return value.replace(BEARER_PATTERN, `Bearer ${REDACTED}`);
}

export function redactLogValue(
  value: unknown,
  seen = new WeakSet<object>(),
): unknown {
  if (typeof value === "string") return sanitizeString(value);
  if (value === null || value === undefined || typeof value !== "object") {
    return value;
  }
  if (value instanceof Error) {
    return {
      name: value.name,
      message: sanitizeString(value.message),
      ...(value.stack ? { stack: sanitizeString(value.stack) } : {}),
    };
  }
  if (value instanceof Date) return value.toISOString();
  if (seen.has(value)) return "[Circular]";
  seen.add(value);
  if (Array.isArray(value)) {
    return value.map((item) => redactLogValue(item, seen));
  }
  const output: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    output[key] = SENSITIVE_KEY_PATTERN.test(key)
      ? REDACTED
      : redactLogValue(entry, seen);
  }
  return output;
}

export class JsonLoggerService implements LoggerService {
  private readonly levels: Set<LogLevel>;

  constructor(
    levels: readonly LogLevel[] = process.env.NODE_ENV === "production"
      ? ["log", "warn", "error", "fatal"]
      : ["log", "warn", "error", "fatal", "debug", "verbose"],
  ) {
    this.levels = new Set(levels);
  }

  log(message: unknown, ...optionalParams: unknown[]): void {
    this.write("log", message, optionalParams);
  }

  error(message: unknown, ...optionalParams: unknown[]): void {
    this.write("error", message, optionalParams);
  }

  warn(message: unknown, ...optionalParams: unknown[]): void {
    this.write("warn", message, optionalParams);
  }

  debug(message: unknown, ...optionalParams: unknown[]): void {
    this.write("debug", message, optionalParams);
  }

  verbose(message: unknown, ...optionalParams: unknown[]): void {
    this.write("verbose", message, optionalParams);
  }

  fatal(message: unknown, ...optionalParams: unknown[]): void {
    this.write("fatal", message, optionalParams);
  }

  private write(
    level: LogLevel,
    message: unknown,
    optionalParams: unknown[],
  ): void {
    if (!this.levels.has(level)) return;
    const params = [...optionalParams];
    let context: string | undefined;
    let stack: string | undefined;
    const last = params[params.length - 1];
    if (typeof last === "string") {
      context = last;
      params.pop();
    }
    const first = params[0];
    if ((level === "error" || level === "fatal") && typeof first === "string") {
      stack = sanitizeString(first);
      params.shift();
    }
    const entry: Record<string, unknown> = {
      timestamp: new Date().toISOString(),
      level,
      ...(context ? { context } : {}),
      // @feature:otel:start
      ...traceFields(),
      // @feature:otel:end
      message: redactLogValue(message),
      ...(stack ? { stack } : {}),
      ...(params.length > 0 ? { meta: redactLogValue(params) } : {}),
    };
    const line = `${JSON.stringify(entry)}\n`;
    if (level === "error" || level === "fatal") {
      process.stderr.write(line);
    } else {
      process.stdout.write(line);
    }
  }
}
