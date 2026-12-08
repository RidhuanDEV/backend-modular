import type { Request, Response, NextFunction } from "express";
import { ZodError, type ZodType } from "zod";
import { HttpError } from "../errors/http-error.js";

interface ValidationSchemas {
  body?: ZodType;
  query?: ZodType;
  params?: ZodType;
}

type ValidatedValue<T = unknown> = { schema: ZodType<T>; value: T };
type InputSource = keyof ValidationSchemas;
const validated = new WeakMap<
  Request,
  Partial<Record<InputSource, ValidatedValue>>
>();

function matchesSchema<T>(
  entry: ValidatedValue | undefined,
  schema: ZodType<T>,
): entry is ValidatedValue<T> {
  return entry?.schema === schema;
}

export function validatedInput<T>(
  req: Request,
  source: InputSource,
  schema: ZodType<T>,
): T {
  const entry = validated.get(req)?.[source];
  if (!matchesSchema(entry, schema))
    throw new Error(`Missing validated request ${source}`);
  return entry.value;
}

export function validate(schemas: ValidationSchemas) {
  return async (
    req: Request,
    _res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const input = validated.get(req) ?? {};
      if (schemas.body) {
        const parsed = await schemas.body.parseAsync(req.body);
        req.body = parsed;
        input.body = { schema: schemas.body, value: parsed };
      }

      if (schemas.query) {
        const parsed = await schemas.query.parseAsync(req.query);
        // Express 5 exposes req.query as a prototype getter that re-parses the URL on
        // every access, so mutating it is lost. Shadow it on the request instead.
        Object.defineProperty(req, "query", {
          value: parsed,
          writable: true,
          configurable: true,
          enumerable: true,
        });
        input.query = { schema: schemas.query, value: parsed };
      }

      if (schemas.params) {
        const parsed = await schemas.params.parseAsync(req.params);
        Object.assign(req.params, parsed);
        input.params = { schema: schemas.params, value: parsed };
      }

      validated.set(req, input);
      next();
    } catch (err: unknown) {
      if (err instanceof ZodError) {
        next(HttpError.badRequest("Validation failed", err.issues));
      } else {
        next(err);
      }
    }
  };
}
