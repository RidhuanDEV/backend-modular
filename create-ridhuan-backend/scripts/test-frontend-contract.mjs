import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { matches, verifyFrontendContract } from "./frontend-contract.mjs";

const at = "2026-12-19T00:00:00Z";
const credentials = { email: "admin@example.test", password: "synthetic" };

// A minimal conforming backend. Each case breaks one field and must be rejected.
async function run(id, change = () => {}) {
  const grant = { id: "p1", name: "manage_users" };
  const files = { id: "p2", name: "manage_uploads" };
  const file = { id: "f1", originalName: "contract.pdf", mimeType: "application/pdf", size: 17, createdAt: at };
  const note = { id: "n1", recipientId: "u1", title: "t", body: "b", emailStatus: "NOT_REQUESTED", readAt: null, createdAt: at };
  const ok = (data, extra = {}) => ({ status: 200, body: { success: true, data, ...extra } });
  const fail = (status) => ({ status, body: { success: false, message: "No" } });
  const tokens = { token: "a", refreshToken: "r", tokenType: "Bearer" };
  const user = { id: "u1", email: credentials.email, roleId: "r1", role: { id: "r1", name: "admin", permissions: [grant, files] } };
  const routes = {
    "POST /api/auth/login": ok({ ...tokens }),
    "POST /api/auth/refresh": ok({ ...tokens }),
    "POST /api/auth/register": { ...ok({ id: "u2" }), status: 201 },
    "GET /api/auth/me": ok({ id: "u1", email: credentials.email, roleId: "r1", permissions: [grant.name, files.name] }),
    member: ok({ id: "u2", email: "member@example.test", roleId: "r2", permissions: [] }),
    "GET /api/users/u2": ok({ id: "u2", email: "member@example.test", roleId: "r2", role: { id: "r2", name: "user", permissions: [] } }),
    "PATCH /api/users/u2": ok({ id: "u2", email: "member@example.test", roleId: "r2" }),
    "GET /api/users": ok([user], { meta: { page: 1, limit: 1, totalItems: 1, totalPages: 1, hasNextPage: false, hasPrevPage: false } }),
    "GET /api/users/u1": ok(user),
    "GET /api/roles": ok([{ id: "r1", name: "admin", permissions: [{ permission: grant }] }]),
    "GET /api/permissions": ok([grant]),
    "POST /api/notifications": { ...ok(note), status: 201 },
    "GET /api/notifications": ok([note]),
    "GET /api/notifications/stream": {
      status: 200, type: "text/event-stream",
      text: `: heartbeat\n\nid:${note.id}\nevent:notification\ndata:${JSON.stringify(note)}\n\n`,
    },
    "POST /api/upload": { ...ok(file), status: 201 },
    "GET /api/upload/f1": ok(file),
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
    // Only the member signs in with a generated contract address.
    if (path === "/api/auth/login" && raw.includes("contract."))
      reply = { status: 200, body: { success: true, data: { token: "member", refreshToken: "m" } } };
    if (path === "/api/auth/me" && request.headers.authorization === "Bearer member") reply = routes.member;
    if (path === "/api/auth/me" && !request.headers.authorization) reply = routes.unauthorized;
    response.writeHead(reply.status, { "content-type": reply.type ?? "application/json" });
    response.end(reply.text ?? (reply.type ? "plain" : JSON.stringify(reply.body)));
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  try {
    await verifyFrontendContract({ id, baseURL: `http://127.0.0.1:${server.address().port}`, credentials });
  } finally {
    await new Promise((done) => server.close(done));
  }
}

test("accepts a conforming backend and extra fields", () => run("express-typescript"));

const broken = {
  "login without token": [(r) => { delete r["POST /api/auth/login"].body.data.token; }, /login\.token/],
  "me without email": [(r) => { delete r["GET /api/auth/me"].body.data.email; }, /me\.email/],
  "me with a credential": [(r) => { r["GET /api/auth/me"].body.data.passwordHash = "x"; }, /credential/],
  "me without permissions": [(r) => { delete r["GET /api/auth/me"].body.data.permissions; }, /me\.permissions/],
  "me with a stale permission": [(r) => { r["GET /api/auth/me"].body.data.permissions = ["manage_users", "manage_roles", "manage_uploads"]; }, /differs from the granted/],
  "a member shown extra permissions": [(r) => { r.member.body.data.permissions = ["manage_users"]; }, /differs from the granted/],
  "a member holding administrator permissions": [(r) => {
    r.member.body.data.permissions = ["manage_users", "manage_uploads"];
    r["GET /api/users/u2"].body.data.role.permissions = [{ id: "p1", name: "manage_users" }, { id: "p2", name: "manage_uploads" }];
  }, /holds administrator permissions/],
  "partial updates refused as incomplete": [(r) => { r["PATCH /api/users/u2"] = r.invalid; }, /PATCH \/api\/users\/u2 returned 400/],
  "a partial update that clears the role": [(r) => { r["PATCH /api/users/u2"].body.data.roleId = null; }, /partial user update/],
  "users without pagination": [(r) => { delete r["GET /api/users"].body.meta; }, /users meta/],
  "role permissions as names": [(r) => { r["GET /api/roles"].body.data[0].permissions = ["manage_users"]; }, /roles\[0\]\.permissions/],
  "numeric timestamp": [(r) => { r["POST /api/notifications"].body.data.createdAt = 1; }, /createdAt/],
  "read without a time": [(r) => { r["PATCH /api/notifications/n1/read"].body.data.readAt = null; }, /no read time/],
  "a stream that sends the whole list": [(r) => {
    r["GET /api/notifications/stream"].text = 'event: notifications\ndata: {"data":[]}\n\n';
  }, /streamed notification/],
  "a stream without resumable ids": [(r) => {
    const stream = r["GET /api/notifications/stream"];
    stream.text = stream.text.replace("id:n1\n", "");
  }, /Expected values to be strictly deep-equal/],
  "an upload without its name": [(r) => { delete r["POST /api/upload"].body.data.originalName; }, /uploaded file\.originalName/],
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
