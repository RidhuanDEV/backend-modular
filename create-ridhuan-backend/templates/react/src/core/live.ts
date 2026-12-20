import type { ApiClient } from "./api/client";
import { endpoints } from "./api/endpoints";
import { ApiError } from "./api/errors";
import { notification, type Notification } from "./api/schemas";

const FIRST_WAIT_MS = 1_000;
const LONGEST_WAIT_MS = 60_000;
/** The backends send a sign of life every 15 seconds. */
const SILENCE_MS = 45_000;

interface ServerEvent {
  readonly event: string;
  readonly data: string;
}

/** Collects text until an empty line completes an event. */
class EventParser {
  private pending = "";
  private event = "message";
  private data: string[] = [];

  /** Returns the events that this text completes. */
  read(text: string): ServerEvent[] {
    const lines = (this.pending + text).split(/\r?\n/);
    this.pending = lines.pop() ?? "";
    return lines.flatMap((line) => this.readLine(line));
  }

  private readLine(line: string): ServerEvent[] {
    if (line === "") {
      return this.finish();
    }
    const [, name, value = ""] = /^([^:]*):? ?(.*)$/.exec(line) ?? [];
    if (name === "event") {
      this.event = value;
    } else if (name === "data") {
      this.data.push(value);
    }
    return [];
  }

  private finish(): ServerEvent[] {
    const { event, data } = this;
    this.event = "message";
    this.data = [];
    return data.length > 0 ? [{ event, data: data.join("\n") }] : [];
  }
}

/**
 * Reads server-sent events from a reply. EventSource cannot send the access
 * token, and a token in the address would end up in logs.
 */
export async function* readEvents(
  body: ReadableStream<Uint8Array>,
  onSignOfLife: () => void,
): AsyncGenerator<ServerEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const parser = new EventParser();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        return;
      }
      onSignOfLife();
      yield* parser.read(decoder.decode(value, { stream: true }));
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

async function* arrivals(
  api: ApiClient,
  after: string | undefined,
  signal: AbortSignal,
  onSignOfLife: () => void,
): AsyncGenerator<Notification> {
  const body = await api.open(endpoints.notifications.stream, after, signal);
  for await (const { event, data } of readEvents(body, onSignOfLife)) {
    if (event === "notification") {
      yield notification.parse(JSON.parse(data));
    }
  }
}

interface Follow {
  /** The newest notification already on screen. Older ones are not repeated. */
  readonly after: string | undefined;
  readonly signal: AbortSignal;
  readonly onArrival: (item: Notification) => void;
}

/** Reports new notifications until `signal` stops it or the server refuses. */
export async function followNotifications(
  api: ApiClient,
  { after, signal, onArrival }: Follow,
): Promise<void> {
  let newest = after;
  let wait = FIRST_WAIT_MS;
  while (!signal.aborted) {
    const connection = new AbortController();
    const watch = new Watch(() => {
      connection.abort();
    });
    const stop = AbortSignal.any([signal, connection.signal]);
    const onSignOfLife = (): void => {
      wait = FIRST_WAIT_MS;
      watch.restart();
    };
    try {
      for await (const item of arrivals(api, newest, stop, onSignOfLife)) {
        newest = item.id;
        onArrival(item);
      }
    } catch (error) {
      if (isFinal(error)) {
        return;
      }
    } finally {
      watch.stop();
    }
    await pause(wait, signal);
    wait = Math.min(wait * 2, LONGEST_WAIT_MS);
  }
}

/** Calls `onSilence` unless it is restarted in time. */
class Watch {
  private readonly onSilence: () => void;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(onSilence: () => void) {
    this.onSilence = onSilence;
    this.restart();
  }

  restart(): void {
    this.stop();
    this.timer = setTimeout(this.onSilence, SILENCE_MS);
  }

  stop(): void {
    clearTimeout(this.timer);
  }
}

/** Too many open tabs (429) and server errors pass. Other refusals stay. */
function isFinal(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    error.status !== undefined &&
    error.status < 500 &&
    error.status !== 429
  );
}

function pause(milliseconds: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(finish, milliseconds);
    function finish(): void {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    }
    signal.addEventListener("abort", finish);
    if (signal.aborted) {
      finish();
    }
  });
}
