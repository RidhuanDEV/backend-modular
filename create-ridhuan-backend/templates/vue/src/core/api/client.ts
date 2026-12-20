import { z } from "zod";
import type { Session } from "../session";
import { endpoints, type Endpoint } from "./endpoints";
import { ApiError } from "./errors";
import { pageMeta, type PageMeta } from "./schemas";

const TIMEOUT_MS = 15_000;
// @feature:uploads:start
const UPLOAD_TIMEOUT_MS = 120_000;
// @feature:uploads:end
const RENEWAL_LOCK = "session-renewal";

const success = z.object({
  success: z.literal(true),
  data: z.unknown(),
  meta: pageMeta.optional(),
});
const failure = z.object({ message: z.string().min(1) });

type PathParams<Path extends string> =
  Path extends `${string}{${infer Name}}${infer Rest}`
    ? Name | PathParams<Rest>
    : never;

type Part<Key extends string, Value> = [Value] extends [undefined]
  ? { readonly [K in Key]?: undefined }
  : { readonly [K in Key]: Value };

/** Only the parts that the endpoint declares. The compiler asks for each one. */
export type ApiRequest<
  Path extends string,
  Body extends z.ZodType,
  Query extends z.ZodType,
> = Part<"body", z.input<Body>> &
  Part<"query", z.input<Query>> &
  ([PathParams<Path>] extends [never]
    ? { readonly params?: undefined }
    : { readonly params: Readonly<Record<PathParams<Path>, string>> });

export interface Reply<Data> {
  readonly data: Data;
  readonly meta: PageMeta | undefined;
}

type Send = (url: string, init: RequestInit) => Promise<Response>;

interface Outgoing {
  readonly url: string;
  readonly method: string;
  readonly body: string | FormData | undefined;
  readonly signal: AbortSignal | undefined;
  readonly headers?: Readonly<Record<string, string>>;
  /** Null for a reply that stays open. Its reader watches the connection. */
  readonly timeout?: number | null;
}

export class ApiClient {
  private readonly session: Session;
  private readonly send: Send;
  private renewal: Promise<void> | null = null;

  constructor(session: Session, send: Send = (url, init) => fetch(url, init)) {
    this.session = session;
    this.send = send;
  }

  async call<
    Path extends string,
    Body extends z.ZodType,
    Query extends z.ZodType,
    Data extends z.ZodType,
  >(
    endpoint: Endpoint<Path, Body, Query, Data>,
    request: ApiRequest<Path, Body, Query>,
    signal?: AbortSignal,
  ): Promise<Reply<z.output<Data>>> {
    const body = validated(endpoint.body, request.body);
    const query = validated(endpoint.query, request.query);
    const outgoing: Outgoing = {
      url: buildUrl(endpoint.path, request.params, query),
      method: endpoint.method,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
      // @feature:uploads:start
      ...(endpoint.multipart === true
        ? { body: toForm(body), timeout: UPLOAD_TIMEOUT_MS }
        : {}),
      // @feature:uploads:end
    };
    const isPublic = endpoint.access === "public";
    const response = isPublic
      ? await this.deliver(outgoing, null)
      : await this.deliverSignedIn(outgoing);
    return readReply(response, endpoint.data, endpoint.method !== "GET");
  }

  /** Follows every page, for pickers that need the whole list. */
  async all<Path extends string, Item>(
    endpoint: Endpoint<
      Path,
      z.ZodUndefined,
      z.ZodType<{ page?: number | undefined }, { page?: number | undefined }>,
      z.ZodType<Item[]>
    >,
    signal?: AbortSignal,
  ): Promise<Item[]> {
    const items: Item[] = [];
    let page: number | undefined;
    for (;;) {
      // Some backends do not paginate this list and reject `page`, so it starts unset.
      const query = page === undefined ? {} : { page };
      const outgoing: Outgoing = {
        url: buildUrl(endpoint.path, undefined, query),
        method: endpoint.method,
        body: undefined,
        signal,
      };
      const response = await this.deliverSignedIn(outgoing);
      const reply = await readReply(response, endpoint.data, false);
      items.push(...reply.data);
      if (!reply.meta?.hasNextPage) {
        return items;
      }
      page = reply.meta.page + 1;
    }
  }

  // @feature:notifications:start
  /** Opens a stream of server-sent events after `lastEventId`. */
  async open<Path extends string>(
    endpoint: Endpoint<Path, z.ZodUndefined, z.ZodUndefined, z.ZodType>,
    lastEventId: string | undefined,
    signal: AbortSignal,
  ): Promise<ReadableStream<Uint8Array>> {
    const response = await this.deliverSignedIn({
      url: endpoint.path,
      method: endpoint.method,
      body: undefined,
      signal,
      headers: {
        Accept: "text/event-stream",
        ...(lastEventId === undefined ? {} : { "Last-Event-ID": lastEventId }),
      },
      timeout: null,
    });
    if (!response.ok || response.body === null) {
      // Never resolves for a refusal: this throws its message.
      await readReply(response, endpoint.data, false);
      throw new ApiError({ kind: "contract", message: "The stream is empty." });
    }
    return response.body;
  }
  // @feature:notifications:end

  async login(
    body: z.input<typeof endpoints.session.login.body>,
  ): Promise<void> {
    const reply = await this.call(endpoints.session.login, { body });
    this.session.start(reply.data.token);
  }

  /** Clears this browser even when the server cannot be reached. */
  async logout(): Promise<void> {
    try {
      await this.call(endpoints.session.logout, { body: {} });
    } finally {
      this.session.end();
    }
  }

  /** True when the refresh cookie opened a session. */
  async restore(): Promise<boolean> {
    if (this.session.token !== null) {
      return true;
    }
    if (!this.session.mayBeRestored) {
      return false;
    }
    try {
      await this.renew();
      return true;
    } catch (error) {
      if (error instanceof ApiError && error.endsSession) {
        return false;
      }
      throw error;
    }
  }

  private async deliverSignedIn(outgoing: Outgoing): Promise<Response> {
    const used = this.session.token;
    const response = await this.deliver(outgoing, used);
    if (response.status !== 401) {
      return response;
    }
    // 401 means nothing was executed, so sending the request again is safe.
    if (this.session.token === used) {
      await this.renew();
    }
    const retried = await this.deliver(outgoing, this.session.token);
    if (retried.status === 401) {
      this.session.end();
    }
    return retried;
  }

  /** Requests that fail together share one renewal. */
  private renew(): Promise<void> {
    this.renewal ??= inOneTabAtATime(() => this.requestRenewal()).finally(
      () => {
        this.renewal = null;
      },
    );
    return this.renewal;
  }

  private async requestRenewal(): Promise<void> {
    try {
      const reply = await this.call(endpoints.session.refresh, { body: {} });
      this.session.start(reply.data.token);
    } catch (error) {
      if (error instanceof ApiError && error.endsSession) {
        this.session.end();
      }
      throw error;
    }
  }

  private async deliver(
    outgoing: Outgoing,
    token: string | null,
  ): Promise<Response> {
    const headers = new Headers({
      Accept: "application/json",
      // Required by the backends for cookie requests. Other sites cannot set it.
      "X-Requested-With": "XMLHttpRequest",
      ...outgoing.headers,
    });
    // The browser sets the type of a form, because only it knows the boundary.
    if (typeof outgoing.body === "string") {
      headers.set("Content-Type", "application/json");
    }
    if (token !== null) {
      headers.set("Authorization", `Bearer ${token}`);
    }
    const { signal, timeout: limit = TIMEOUT_MS } = outgoing;
    const timeout = limit === null ? undefined : AbortSignal.timeout(limit);
    const stops = [signal, timeout].filter((item) => item !== undefined);
    try {
      return await this.send(outgoing.url, {
        method: outgoing.method,
        headers,
        body: outgoing.body ?? null,
        credentials: "same-origin",
        cache: "no-store",
        signal: AbortSignal.any(stops),
      });
    } catch (cause) {
      if (signal?.aborted) {
        throw cause;
      }
      const unconfirmed = outgoing.method !== "GET";
      throw timeout?.aborted
        ? new ApiError({
            kind: "timeout",
            message: "The server took too long to answer.",
            unconfirmed,
            cause,
          })
        : new ApiError({
            kind: "offline",
            message: "The server could not be reached.",
            unconfirmed,
            cause,
          });
    }
  }
}

/**
 * The backend ends the whole session when a refresh token is used twice, so two
 * tabs must not refresh with the same cookie at once.
 */
async function inOneTabAtATime(work: () => Promise<void>): Promise<void> {
  // Web Locks need HTTPS or localhost.
  if (!("locks" in navigator)) {
    return work();
  }
  await navigator.locks.request(RENEWAL_LOCK, work);
}

function validated<Schema extends z.ZodType>(
  schema: Schema,
  value: unknown,
): z.output<Schema> {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new ApiError({
      kind: "invalid",
      message: z.prettifyError(result.error),
      cause: result.error,
    });
  }
  return result.data;
}

// @feature:uploads:start
const formValues = z.record(z.string(), z.union([z.file(), z.string()]));

function toForm(body: unknown): FormData {
  const form = new FormData();
  for (const [key, value] of Object.entries(formValues.parse(body))) {
    form.append(key, value);
  }
  return form;
}
// @feature:uploads:end

const queryValues = z
  .record(z.string(), z.union([z.string(), z.number(), z.undefined()]))
  .optional();

function buildUrl(
  path: string,
  params: Readonly<Record<string, string>> | undefined,
  query: unknown,
): string {
  const filled = path.replace(/\{(\w+)\}/g, (_match, name: string) =>
    encodeURIComponent(params?.[name] ?? ""),
  );
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(queryValues.parse(query) ?? {})) {
    if (value !== undefined && value !== "") {
      search.set(key, String(value));
    }
  }
  return search.size > 0 ? `${filled}?${search}` : filled;
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();
  try {
    const value: unknown = JSON.parse(text);
    return value;
  } catch {
    return undefined;
  }
}

async function readReply<Schema extends z.ZodType>(
  response: Response,
  schema: Schema,
  isWrite: boolean,
): Promise<Reply<z.output<Schema>>> {
  const json = response.status === 204 ? undefined : await readJson(response);
  if (!response.ok) {
    const { data } = failure.safeParse(json);
    throw new ApiError({
      kind: "rejected",
      status: response.status,
      message: data?.message ?? `The server answered ${response.status}.`,
    });
  }
  const envelope =
    response.status === 204
      ? { data: undefined, meta: undefined }
      : success.safeParse(json).data;
  const data = schema.safeParse(envelope?.data);
  if (envelope === undefined || !data.success) {
    throw new ApiError({
      kind: "contract",
      message: "The server sent a reply this version does not understand.",
      unconfirmed: isWrite,
      cause: data.error,
    });
  }
  return { data: data.data, meta: envelope.meta };
}
