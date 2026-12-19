// The HTTP shapes a generated frontend may rely on, checked against a running backend.
// Extra fields are allowed. Differences that need a breaking change are listed here, so new drift fails.
import assert from "node:assert/strict";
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
  me: { id: text, email: text, roleId: text },
  user: { id: text, email: text, roleId: text, role: { id: text, name: text, permissions: listOf(permission) } },
  role: { id: text, name: text, permissions: listOf({ permission }) },
  permission,
  notification: {
    id: text, recipientId: text, title: text, body: text, emailStatus: text,
    readAt: (value) => value === null || instant(value), createdAt: instant,
  },
  pagination: {
    page: count, limit: count, totalItems: count, totalPages: count, hasNextPage: flag, hasPrevPage: flag,
  },
};
// Rust ships a fixed permission catalog, so roles carry permission names only.
const variants = { rust: { role: { id: text, name: text, permissions: listOf(text) } } };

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

export async function verifyFrontendContract({ id, baseURL, credentials }) {
  const expected = { ...shapes, ...variants[id] };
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
  check("login", login, expected.tokens);
  const session = (
    await call("/api/auth/refresh", { method: "POST", body: { refreshToken: login.refreshToken } })
  ).data;
  check("refresh", session, expected.tokens);
  const { token } = session;

  const me = (await call("/api/auth/me", { token })).data;
  check("me", me, expected.me);
  assert(!/password|hash/i.test(JSON.stringify(me)), `${id} frontend contract: me exposes a credential field`);

  const page = await call("/api/users?page=1&limit=1", { token });
  check("users", page.data, listOf(expected.user));
  check("users meta", page.meta, expected.pagination);
  assert.equal(page.data.length, 1);
  assert.equal(page.meta.limit, 1);
  check("user", (await call(`/api/users/${me.id}`, { token })).data, expected.user);

  for (const [path, shape] of [["/api/roles", expected.role], ["/api/permissions", expected.permission]]) {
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
  check("created notification", created, expected.notification);
  assert.equal(created.readAt, null);
  const inbox = (await call("/api/notifications", { token })).data;
  check("notifications", inbox, listOf(expected.notification));
  const read = (await call(`/api/notifications/${created.id}/read`, { method: "PATCH", token })).data;
  check("read notification", read, expected.notification);
  assert(instant(read.readAt), `${id} frontend contract: read notification has no read time`);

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
