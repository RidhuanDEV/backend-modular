/**
 * - `offline`: the request got no reply.
 * - `timeout`: the reply took too long.
 * - `contract`: the reply does not match its schema.
 * - `invalid`: the request does not match its schema and was never sent.
 * - `rejected`: the server answered with an error.
 */
export type ApiFailure =
  "offline" | "timeout" | "contract" | "invalid" | "rejected";

interface ApiErrorDetails {
  readonly kind: ApiFailure;
  readonly message: string;
  readonly status?: number;
  readonly unconfirmed?: boolean;
  readonly cause?: unknown;
}

export class ApiError extends Error {
  readonly kind: ApiFailure;
  readonly status: number | undefined;
  /** A write may have been saved although no usable reply arrived. */
  readonly unconfirmed: boolean;

  constructor(details: ApiErrorDetails) {
    super(details.message, { cause: details.cause });
    this.name = "ApiError";
    this.kind = details.kind;
    this.status = details.status;
    this.unconfirmed = details.unconfirmed ?? false;
  }

  get endsSession(): boolean {
    return this.status === 401 || this.status === 403;
  }
}

/** Text that is safe to show. Unexpected errors keep their details in the console. */
export function describeError(error: unknown): string {
  if (error instanceof ApiError) {
    return error.unconfirmed
      ? `${error.message} Your change may have been saved. Reload before trying again.`
      : error.message;
  }
  return "Something went wrong. Try again.";
}
