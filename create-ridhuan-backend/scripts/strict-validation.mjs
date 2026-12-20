// Sends the same invalid input to a running backend and fails on any success or server error.
// docs/FRONTEND-CONTRACT.md publishes these limits, and the frontend schemas repeat them.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const rejected = [400, 422];
const email = () => `strict.${randomUUID()}@example.test`;
const password = "Strict-pass-12345";
const id = "11111111-1111-4111-8111-111111111111";

// [name, method, path, body]. A string body is sent as it is.
const bodies = (url, valid, broken, method = "POST") =>
  Object.entries(broken).map(([name, change]) => [
    `${method} ${url}: ${name}`,
    method,
    url,
    typeof change === "function" ? change(valid) : { ...valid, ...change },
  ]);
const shape = {
  "unknown field": { unexpected: true },
  "array body": (valid) => [valid],
  "null body": () => "null",
  "broken JSON": () => "{",
  "two JSON values": (valid) => `${JSON.stringify(valid)} {}`,
};

export function cases() {
  const account = { email: email(), password };
  const credentials = {
    ...shape,
    "email is a number": { email: 1 },
    "email is null": { email: null },
    "email is missing": { email: undefined },
    "email has no domain": { email: "person" },
    "email is too long": { email: `${"a".repeat(60)}@${"b".repeat(60)}.${"c".repeat(60)}.${"d".repeat(60)}.${"e".repeat(60)}.test` },
    "password is a number": { password: 12345678901234 },
    "password is empty": { password: "" },
    "password is missing": { password: undefined },
  };
  const named = (maximum) => ({
    ...shape,
    "name is empty": { name: "" },
    "name is only spaces": { name: "   " },
    "name is too long": { name: "n".repeat(maximum + 1) },
    "name is a number": { name: 1 },
    "name is missing": { name: undefined },
  });
  const notification = { recipientId: id, title: "Title", body: "Body" };
  const queries = [
    "page=0", "page=-1", "page=1.5", "page=x", "page=", "limit=0", "limit=101", "limit=x", "unexpected=1",
    "orderBy=up", "sortBy=password", "fields=password",
  ];
  return [
    ...bodies("/api/auth/register", account, {
      ...credentials,
      "password is too short": { password: "Ab1-x" },
      "password is over the byte limit": { password: "é".repeat(37) },
    }),
    ...bodies("/api/auth/login", account, credentials),
    ...bodies("/api/roles", { name: `strict ${randomUUID().slice(0, 8)}` }, named(64)),
    ...bodies(`/api/roles/${id}/permissions`, { permissionIds: [id] }, {
      ...shape,
      "permissionIds is missing": { permissionIds: undefined },
      "permissionIds is a string": { permissionIds: id },
      "permissionIds has an invalid id": { permissionIds: ["x"] },
      "permissionIds repeats an id": { permissionIds: [id, id] },
      "permissionIds is empty": { permissionIds: [] },
    }),
    ...bodies(`/api/users/${id}`, { roleId: id }, { ...shape, "roleId is invalid": { roleId: "x" }, "roleId is null": { roleId: null } }, "PATCH"),
    ...bodies("/api/permissions", { name: `strict ${randomUUID().slice(0, 8)}` }, named(128)),
    ...bodies("/api/users", { ...account, roleId: id }, { ...credentials, "roleId is invalid": { roleId: "x" }, "roleId is missing": { roleId: undefined } }),
    ...bodies("/api/notifications", notification, {
      ...shape,
      "recipientId is invalid": { recipientId: "x" },
      "title is empty": { title: "" },
      "title is only spaces": { title: "   " },
      "title has a line break": { title: "a\r\nBcc: b" },
      "title is too long": { title: "t".repeat(161) },
      "body is only spaces": { body: "   " },
      "body is too long": { body: "b".repeat(4001) },
      "sendEmail is a string": { sendEmail: "true" },
    }),
    ...queries.map((query) => [`GET /api/users?${query}`, "GET", `/api/users?${query}`]),
    ["GET /api/notifications?cursor=x", "GET", "/api/notifications?cursor=x"],
    ...["users", "roles", "permissions"].map((name) => [
      `GET /api/${name}/{id}: invalid id`, "GET", `/api/${name}/not-a-uuid`,
    ]),
  ];
}

export async function verifyStrictValidation({ id: template, baseURL, credentials }) {
  const send = async (method, path, body, token, type = "application/json") => {
    const response = await fetch(baseURL + path, {
      method,
      headers: {
        connection: "close",
        ...(body === undefined ? {} : { "content-type": type }),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined || typeof body === "string" ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    const reply = await response.text();
    return { status: response.status, reply };
  };
  const login = await send("POST", "/api/auth/login", credentials);
  assert.equal(login.status, 200, `${template}: administrator login returned ${login.status}`);
  const { token } = JSON.parse(login.reply).data;

  const problems = [];
  const expect = async (name, allowed, ...request) => {
    let result;
    try {
      result = await send(...request);
    } catch (error) {
      problems.push(`${name} -> no response (${error.name})`);
      return;
    }
    const { status, reply } = result;
    let envelope = false;
    try {
      const { success, message } = JSON.parse(reply);
      envelope = success === false && typeof message === "string" && message.length > 0;
    } catch {}
    if (!allowed.includes(status) || !envelope) problems.push(`${name} -> ${status}${envelope ? "" : " without an error body"}`);
  };
  for (const [name, method, path, body] of cases()) {
    // Some routers refuse an invalid id before validation, which is just as strict.
    const allowed = path.endsWith("not-a-uuid") ? [...rejected, 404] : rejected;
    const open = path === "/api/auth/register" || path === "/api/auth/login";
    await expect(name, allowed, method, path, body, open ? undefined : token);
  }
  // A huge page number may be refused or empty, but must never overflow into a server error.
  const far = await send("GET", "/api/users?page=2147483647&limit=100", undefined, token);
  if (far.status >= 500) problems.push(`GET /api/users: huge page -> ${far.status}`);
  await expect("POST /api/roles: text body", [...rejected, 415], "POST", "/api/roles", '{"name":"x"}', token, "text/plain");
  await expect("POST /api/roles: 3 MiB body", [...rejected, 413], "POST", "/api/roles", JSON.stringify({ name: "n".repeat(3 * 1024 * 1024) }), token);
  assert.deepEqual(problems, [], `${template} accepted or mishandled invalid input:\n${problems.join("\n")}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [template, baseURL] = process.argv.slice(2);
  const { CONTRACT_EMAIL, CONTRACT_PASSWORD } = process.env;
  if (!template || !baseURL || !CONTRACT_EMAIL || !CONTRACT_PASSWORD)
    throw new Error("Usage: CONTRACT_EMAIL=... CONTRACT_PASSWORD=... node strict-validation.mjs <template> <base URL>");
  await verifyStrictValidation({ id: template, baseURL, credentials: { email: CONTRACT_EMAIL, password: CONTRACT_PASSWORD } });
  console.log(`${template}: strict validation passed`);
}
