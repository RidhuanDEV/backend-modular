// The HTTP shapes a generated frontend may rely on, checked against a running backend.
// Extra fields are allowed. Differences that need a breaking change are listed here, so new drift fails.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const text = (value) => typeof value === "string" && value.length > 0;
const count = (value) => Number.isInteger(value) && value >= 0;
const flag = (value) => typeof value === "boolean";
const instant = (value) =>
  typeof value === "string" && /T.*(Z|[+-]\d\d:\d\d)$/.test(value) && !Number.isNaN(Date.parse(value));
const listOf = (item) => [item];

const permission = { id: text, name: text };
const shapes = {
  tokens: { token: text, refreshToken: text },
  me: { id: text, email: text, roleId: text, permissions: listOf(text) },
  user: { id: text, email: text, roleId: text, role: { id: text, name: text, permissions: listOf(permission) } },
  role: { id: text, name: text, permissions: listOf({ permission }) },
  permission,
  notification: {
    id: text, recipientId: text, title: text, body: text, emailStatus: text,
    readAt: (value) => value === null || instant(value), createdAt: instant,
  },
  file: { id: text, originalName: text, mimeType: text, size: count, createdAt: instant },
  pagination: {
    page: count, limit: count, totalItems: count, totalPages: count, hasNextPage: flag, hasPrevPage: flag,
  },
};

export function matches(value, shape, path = "data") {
  if (typeof shape === "function") {
    assert(shape(value), `${path} has an unexpected value of type ${value === null ? "null" : typeof value}`);
  } else if (Array.isArray(shape)) {
    assert(Array.isArray(value), `${path} is not an array`);
    value.forEach((item, index) => matches(item, shape[0], `${path}[${index}]`));
  } else {
    assert(value !== null && typeof value === "object" && !Array.isArray(value), `${path} is not an object`);
    for (const [key, field] of Object.entries(shape)) matches(value[key], field, `${path}.${key}`);
  }
}

/** The fields of the first complete server-sent event. */
async function firstEvent(response) {
  const decoder = new TextDecoder();
  let received = "";
  for await (const chunk of response.body) {
    received += decoder.decode(chunk, { stream: true });
    for (const block of received.split(/\r?\n\r?\n/).slice(0, -1)) {
      const fields = Object.fromEntries(
        block.split(/\r?\n/).map((line) => /^([^:]*):? ?(.*)$/.exec(line).slice(1)),
      );
      if (fields.data) return fields;
    }
  }
  throw new Error("The stream ended without an event");
}

export async function verifyFrontendContract({ id, baseURL, credentials }) {
  const call = async (path, { method = "GET", token, body, raw, status = [200] } = {}) => {
    const payload = raw ?? (body === undefined ? undefined : JSON.stringify(body));
    const response = await fetch(baseURL + path, {
      method,
      headers: {
        connection: "close",
        ...(payload === undefined ? {} : { "content-type": "application/json" }),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: payload,
      signal: AbortSignal.timeout(15000),
    });
    const label = `${id} frontend contract: ${method} ${path}`;
    assert(status.includes(response.status), `${label} returned ${response.status}, expected ${status.join(" or ")}`);
    assert.match(response.headers.get("content-type") ?? "", /^application\/json/, `${label} is not JSON`);
    const json = await response.json();
    assert.equal(json.success, response.ok, `${label} has the wrong success flag`);
    if (!response.ok) assert(text(json.message), `${label} has no error message`);
    return json;
  };
  const check = (label, value, shape) => matches(value, shape, `${id} frontend contract: ${label}`);

  const login = (await call("/api/auth/login", { method: "POST", body: credentials })).data;
  check("login", login, shapes.tokens);
  const session = (
    await call("/api/auth/refresh", { method: "POST", body: { refreshToken: login.refreshToken } })
  ).data;
  check("refresh", session, shapes.tokens);
  const { token } = session;

  const me = (await call("/api/auth/me", { token })).data;
  check("me", me, shapes.me);
  assert(!/password|hash/i.test(JSON.stringify(me)), `${id} frontend contract: me exposes a credential field`);

  const page = await call("/api/users?page=1&limit=1", { token });
  check("users", page.data, listOf(shapes.user));
  check("users meta", page.meta, shapes.pagination);
  assert.equal(page.data.length, 1);
  assert.equal(page.meta.limit, 1);

  // The profile must list exactly what an administrator sees on the user, for strong and weak roles.
  const member = { email: `contract.${randomUUID()}@example.test`, password: `Contract-${randomUUID()}` };
  await call("/api/auth/register", { method: "POST", body: member, status: [201] });
  const memberToken = (await call("/api/auth/login", { method: "POST", body: member })).data.token;
  const memberProfile = (await call("/api/auth/me", { token: memberToken })).data;
  check("member me", memberProfile, shapes.me);
  for (const profile of [me, memberProfile]) {
    const user = (await call(`/api/users/${profile.id}`, { token })).data;
    check("user", user, shapes.user);
    assert.deepEqual(
      [...profile.permissions].sort(),
      user.role.permissions.map((item) => item.name).sort(),
      `${id} frontend contract: me.permissions differs from the granted permissions`,
    );
  }
  assert(me.permissions.length, `${id} frontend contract: the administrator has no permissions`);
  assert(
    memberProfile.permissions.length < me.permissions.length,
    `${id} frontend contract: a new member holds administrator permissions`,
  );

  // A partial update must leave the other field alone instead of refusing it as missing.
  const { email, roleId } = memberProfile;
  for (const body of [{ email }, { roleId }]) {
    const updated = (await call(`/api/users/${memberProfile.id}`, { method: "PATCH", token, body })).data;
    assert.deepEqual([updated.email, updated.roleId], [email, roleId], `${id} frontend contract: partial user update`);
  }

  for (const [path, shape] of [["/api/roles", shapes.role], ["/api/permissions", shapes.permission]]) {
    const items = (await call(path, { token })).data;
    check(path, items, listOf(shape));
    assert(items.length, `${id} frontend contract: ${path} is empty`);
  }

  const created = (
    await call("/api/notifications", {
      method: "POST",
      token,
      status: [201],
      body: { recipientId: me.id, title: "Frontend contract", body: "Shape check" },
    })
  ).data;
  check("created notification", created, shapes.notification);
  assert.equal(created.readAt, null);
  const inbox = (await call("/api/notifications", { token })).data;
  check("notifications", inbox, listOf(shapes.notification));
  const read = (await call(`/api/notifications/${created.id}/read`, { method: "PATCH", token })).data;
  check("read notification", read, shapes.notification);
  assert(instant(read.readAt), `${id} frontend contract: read notification has no read time`);

  // Live notifications resume after the last one the browser has seen.
  const next = (
    await call("/api/notifications", {
      method: "POST",
      token,
      status: [201],
      body: { recipientId: me.id, title: "Live", body: "Stream check" },
    })
  ).data;
  const stop = new AbortController();
  const stream = await fetch(`${baseURL}/api/notifications/stream`, {
    headers: { authorization: `Bearer ${token}`, accept: "text/event-stream", "last-event-id": created.id },
    signal: AbortSignal.any([stop.signal, AbortSignal.timeout(15000)]),
  });
  assert.equal(stream.status, 200, `${id} frontend contract: the notification stream returned ${stream.status}`);
  assert.match(stream.headers.get("content-type") ?? "", /^text\/event-stream/);
  const event = await firstEvent(stream);
  stop.abort();
  const streamed = JSON.parse(event.data);
  check("streamed notification", streamed, shapes.notification);
  assert.deepEqual([event.event, event.id, streamed.id], ["notification", next.id, next.id]);

  if (me.permissions.includes("manage_uploads")) {
    const content = "%PDF-1.7 contract";
    const form = new FormData();
    form.append("file", new File([content], "contract.pdf", { type: "application/pdf" }));
    const response = await fetch(`${baseURL}/api/upload`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: form,
      signal: AbortSignal.timeout(15000),
    });
    const { success, data: file } = await response.json();
    assert.deepEqual([response.status, success], [201, true], `${id} frontend contract: upload returned ${response.status}`);
    check("uploaded file", file, shapes.file);
    assert.deepEqual([file.originalName, file.mimeType, file.size], ["contract.pdf", "application/pdf", content.length]);
    assert.equal((await call(`/api/upload/${file.id}`, { token })).data.id, file.id);
  }

  await call("/api/auth/me", { status: [401] });
  await call("/api/auth/login", { method: "POST", raw: "{", status: [400, 422] });
  await call("/api/auth/login", { method: "POST", body: {}, status: [400, 422] });
  await call("/api/frontend-contract-missing", { token, status: [404] });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [id, baseURL] = process.argv.slice(2);
  const { CONTRACT_EMAIL: email, CONTRACT_PASSWORD: password } = process.env;
  if (!id || !baseURL || !email || !password)
    throw new Error("Usage: CONTRACT_EMAIL=... CONTRACT_PASSWORD=... node frontend-contract.mjs <template> <base URL>");
  await verifyFrontendContract({ id, baseURL, credentials: { email, password } });
  console.log(`${id}: frontend contract passed`);
}
