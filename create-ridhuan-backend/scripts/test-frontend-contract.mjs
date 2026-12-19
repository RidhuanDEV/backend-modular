import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { matches, verifyFrontendContract } from "./frontend-contract.mjs";

const at = "2026-12-19T00:00:00Z";
const credentials = { email: "admin@example.test", password: "synthetic" };

// A minimal conforming backend. Each case breaks one field and must be rejected.
async function run(id, change = () => {}) {
  const grant = { id: "p1", name: "manage_users" };
  const note = { id: "n1", recipientId: "u1", title: "t", body: "b", emailStatus: "NOT_REQUESTED", readAt: null, createdAt: at };
  const ok = (data, extra = {}) => ({ status: 200, body: { success: true, data, ...extra } });
  const fail = (status) => ({ status, body: { success: false, message: "No" } });
  const tokens = { token: "a", refreshToken: "r", tokenType: "Bearer" };
  const user = { id: "u1", email: credentials.email, roleId: "r1", role: { id: "r1", name: "admin", permissions: [grant] } };
  const routes = {
    "POST /api/auth/login": ok({ ...tokens }),
    "POST /api/auth/refresh": ok({ ...tokens }),
    "GET /api/auth/me": ok({ id: "u1", email: credentials.email, roleId: "r1" }),
    "GET /api/users": ok([user], { meta: { page: 1, limit: 1, totalItems: 1, totalPages: 1, hasNextPage: false, hasPrevPage: false } }),
    "GET /api/users/u1": ok(user),
    "GET /api/roles": ok([{ id: "r1", name: "admin", permissions: id === "rust" ? ["roles.read"] : [{ permission: grant }] }]),
    "GET /api/permissions": ok([grant]),
    "POST /api/notifications": { ...ok(note), status: 201 },
    "GET /api/notifications": ok([note]),
    "PATCH /api/notifications/n1/read": ok({ ...note, readAt: at }),
    invalid: fail(400), unauthorized: fail(401), missing: fail(404),
  };
  change(routes);
  const server = createServer(async (request, response) => {
    let raw = "";
    for await (const chunk of request) raw += chunk;
    const path = new URL(request.url, "http://fixture").pathname;
    let reply = routes[`${request.method} ${path}`] ?? routes.missing;
    if (path === "/api/auth/login" && !raw.includes("email")) reply = routes.invalid;
    if (path === "/api/auth/me" && !request.headers.authorization) reply = routes.unauthorized;
    response.writeHead(reply.status, { "content-type": reply.type ?? "application/json" });
    response.end(reply.type ? "plain" : JSON.stringify(reply.body));
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  try {
    await verifyFrontendContract({ id, baseURL: `http://127.0.0.1:${server.address().port}`, credentials });
  } finally {
    await new Promise((done) => server.close(done));
  }
}

test("accepts a conforming backend and extra fields", () => run("express-typescript"));
test("accepts the recorded Rust role shape", () => run("rust"));

const broken = {
  "login without token": [(r) => { delete r["POST /api/auth/login"].body.data.token; }, /login\.token/],
  "me without email": [(r) => { delete r["GET /api/auth/me"].body.data.email; }, /me\.email/],
  "me with a credential": [(r) => { r["GET /api/auth/me"].body.data.passwordHash = "x"; }, /credential/],
  "users without pagination": [(r) => { delete r["GET /api/users"].body.meta; }, /users meta/],
  "role names outside Rust": [(r) => { r["GET /api/roles"].body.data[0].permissions = ["manage_users"]; }, /roles\[0\]\.permissions/],
  "numeric timestamp": [(r) => { r["POST /api/notifications"].body.data.createdAt = 1; }, /createdAt/],
  "read without a time": [(r) => { r["PATCH /api/notifications/n1/read"].body.data.readAt = null; }, /no read time/],
  "missing success flag": [(r) => { delete r["GET /api/permissions"].body.success; }, /success flag/],
  "error without message": [(r) => { delete r.missing.body.message; }, /no error message/],
  "plain text error": [(r) => { r.invalid.type = "text/plain"; }, /not JSON/],
};
for (const [name, [change, message]] of Object.entries(broken))
  test("rejects " + name, () => assert.rejects(run("express-typescript", change), message));

test("rejects wrong containers", () => {
  assert.throws(() => matches({}, [String]), /not an array/);
  assert.throws(() => matches([], { id: String }), /not an object/);
});
