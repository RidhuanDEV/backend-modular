import { afterEach, describe, expect, it, vi } from "vitest";
import type { Notification } from "../api/schemas";
import { summarizeUnread } from "../inbox";
import { followNotifications, readEvents } from "../live";
import { fakeBackend, ID, note, refused, stream } from "./backend";

const STREAM = "GET /api/notifications/stream";
const SECOND = "22222222-2222-4222-8222-222222222222";

async function collect(...chunks: string[]) {
  const { body } = stream(...chunks);
  const found = [];
  if (body !== null) {
    for await (const item of readEvents(body, () => undefined)) {
      found.push(item);
    }
  }
  return found;
}

describe("readEvents", () => {
  it("joins events that arrive in pieces and skips heartbeats", async () => {
    expect(
      await collect(
        ": heartbeat\n\nid: 1\nevent: noti",
        "fication\nda",
        'ta: {"a":1}\n\n',
      ),
    ).toEqual([{ event: "notification", data: '{"a":1}' }]);
  });

  it("accepts fields without a space, CRLF and several data lines", async () => {
    expect(await collect("event:a\r\ndata:1\r\ndata:2\r\n\r\n")).toEqual([
      { event: "a", data: "1\n2" },
    ]);
  });

  it("drops an event that was cut off", async () => {
    expect(await collect("data: 1\n")).toEqual([]);
  });
});

describe("followNotifications", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("starts after the newest known item and resumes after each one", async () => {
    vi.useFakeTimers();
    const stop = new AbortController();
    const arrived: Notification[] = [];
    const { api, session, calls } = fakeBackend({
      [STREAM]: (call) =>
        call.headers.get("Last-Event-ID") === ID
          ? stream(
              `event: notification\ndata: ${JSON.stringify({ ...note, id: SECOND })}\n\n`,
            )
          : refused(503, "Service unavailable"),
    });
    session.start("fresh");
    const followed = followNotifications(api, {
      after: ID,
      signal: stop.signal,
      onArrival: (item) => arrived.push(item),
    });
    await vi.advanceTimersByTimeAsync(3_500);
    stop.abort();
    await followed;
    expect(arrived.map((item) => item.id)).toEqual([SECOND]);
    const resumed = calls.map((call) => call.headers.get("Last-Event-ID"));
    // One second, then two: a server that stays down is asked less and less.
    expect(resumed).toEqual([ID, SECOND, SECOND]);
    expect(calls[0]?.headers.get("Authorization")).toBe("Bearer fresh");
  });

  it("opens a new connection when the server goes silent", async () => {
    vi.useFakeTimers();
    const stop = new AbortController();
    const { api, session, calls } = fakeBackend({
      [STREAM]: (call) =>
        new Promise((_resolve, reject) => {
          call.signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        }),
    });
    session.start("fresh");
    const followed = followNotifications(api, {
      after: undefined,
      signal: stop.signal,
      onArrival: () => undefined,
    });
    await vi.advanceTimersByTimeAsync(47_000);
    expect(calls).toHaveLength(2);
    expect(calls[0]?.headers.has("Last-Event-ID")).toBe(false);
    stop.abort();
    await followed;
  });

  it("stops when the server refuses", async () => {
    const { api, session, calls } = fakeBackend({
      [STREAM]: () => refused(400, "Unknown notification cursor"),
    });
    session.start("fresh");
    await followNotifications(api, {
      after: ID,
      signal: new AbortController().signal,
      onArrival: () => undefined,
    });
    expect(calls).toHaveLength(1);
  });
});

describe("summarizeUnread", () => {
  it("counts unread items and lists the latest five", () => {
    const read = { ...note, readAt: note.createdAt };
    expect(summarizeUnread([read])).toEqual({
      badge: "",
      label: "Notifications",
      latest: [],
    });
    const many = summarizeUnread([read, ...Array<Notification>(12).fill(note)]);
    expect(many.badge).toBe("9+");
    expect(many.label).toBe("Notifications, 9+ unread");
    expect(many.latest).toHaveLength(5);
  });
});
