import { afterEach, describe, expect, it } from "vitest";
import { endpoints } from "../api/endpoints";
import { fakeBackend, ID, ME, ok, refused } from "./backend";

const fresh = () => ok({ token: "fresh" });

function signedIn(call: { readonly headers: Headers }): boolean {
  return call.headers.get("Authorization") === "Bearer fresh";
}

afterEach(() => {
  localStorage.clear();
});

describe("ApiClient", () => {
  it("renews once for requests that fail together, then repeats them", async () => {
    const { api, session, calls } = fakeBackend({
      "POST /api/auth/refresh": fresh,
      "GET /api/auth/me": (call) =>
        signedIn(call) ? ok(ME) : refused(401, "Unauthorized"),
    });
    session.start("expired");
    const replies = await Promise.all([
      api.call(endpoints.session.me, {}),
      api.call(endpoints.session.me, {}),
    ]);
    expect(replies.map((reply) => reply.data)).toEqual([ME, ME]);
    const renewals = calls.filter((call) => call.url.endsWith("/refresh"));
    expect(renewals).toHaveLength(1);
    expect(renewals[0]?.headers.get("X-Requested-With")).toBe("XMLHttpRequest");
  });

  it("ends the session when the refresh cookie is no longer valid", async () => {
    const { api, session } = fakeBackend({
      "POST /api/auth/refresh": () => refused(401, "Unauthorized"),
      "GET /api/auth/me": () => refused(401, "Unauthorized"),
    });
    session.start("expired");
    let ended = 0;
    session.onEnd(() => {
      ended += 1;
    });
    await expect(api.call(endpoints.session.me, {})).rejects.toMatchObject({
      status: 401,
    });
    expect(session.token).toBeNull();
    expect(ended).toBe(1);
  });

  it("keeps the session when the server cannot be reached", async () => {
    const { api, session } = fakeBackend({
      "POST /api/auth/refresh": () => Promise.reject(new TypeError("down")),
    });
    session.start("a");
    const restored = fakeBackend({
      "POST /api/auth/refresh": () => Promise.reject(new TypeError("down")),
    });
    await expect(restored.api.restore()).rejects.toMatchObject({
      kind: "offline",
    });
    expect(session.mayBeRestored).toBe(true);
    await expect(api.restore()).resolves.toBe(true);
  });

  it("does not call the server for a visitor who never signed in", async () => {
    const { api, calls } = fakeBackend({});
    await expect(api.restore()).resolves.toBe(false);
    expect(calls).toHaveLength(0);
  });

  it("refuses to send input that breaks the contract", async () => {
    const { api, calls } = fakeBackend({});
    const request = { body: { name: "   " } };
    await expect(
      api.call(endpoints.roles.create, request),
    ).rejects.toMatchObject({ kind: "invalid" });
    expect(calls).toHaveLength(0);
  });

  it("rejects a reply that does not match its schema", async () => {
    const { api, session } = fakeBackend({
      "GET /api/auth/me": () => ok({ ...ME, permissions: "all" }),
    });
    session.start("fresh");
    await expect(api.call(endpoints.session.me, {})).rejects.toMatchObject({
      kind: "contract",
    });
  });

  it("marks a write without a reply as unconfirmed", async () => {
    const { api, session } = fakeBackend({
      "POST /api/roles": () => Promise.reject(new TypeError("down")),
    });
    session.start("fresh");
    const request = { body: { name: "Editor" } };
    await expect(
      api.call(endpoints.roles.create, request),
    ).rejects.toMatchObject({ kind: "offline", unconfirmed: true });
  });

  it("encodes path and query values", async () => {
    const { api, session, calls } = fakeBackend({
      "GET /api/users": () => ok([], undefined),
      [`DELETE /api/users/${ID}`]: () => new Response(null, { status: 204 }),
    });
    session.start("fresh");
    await api.call(endpoints.users.list, {
      query: { page: 1, limit: 10, search: "a&b" },
    });
    await api.call(endpoints.users.remove, { params: { id: ID } });
    expect(calls.map((call) => call.url)).toEqual([
      "/api/users?page=1&limit=10&search=a%26b",
      `/api/users/${ID}`,
    ]);
  });

  it("follows every page of a list", async () => {
    const meta = { limit: 1, totalItems: 2, totalPages: 2 };
    const { api, session, calls } = fakeBackend({
      "GET /api/permissions": (call) =>
        call.url.endsWith("page=2")
          ? ok([{ id: ID, name: "b" }], {
              ...meta,
              page: 2,
              hasNextPage: false,
              hasPrevPage: true,
            })
          : ok([{ id: ID, name: "a" }], {
              ...meta,
              page: 1,
              hasNextPage: true,
              hasPrevPage: false,
            }),
    });
    session.start("fresh");
    const all = await api.all(endpoints.permissions.list);
    expect(all.map((item) => item.name)).toEqual(["a", "b"]);
    expect(calls[0]?.url).toBe("/api/permissions");
  });

  it("signs out here even when the server does not answer", async () => {
    const { api, session } = fakeBackend({
      "POST /api/auth/logout": () => Promise.reject(new TypeError("down")),
    });
    session.start("fresh");
    await expect(api.logout()).rejects.toMatchObject({ kind: "offline" });
    expect(session.token).toBeNull();
    expect(session.mayBeRestored).toBe(false);
  });
});
