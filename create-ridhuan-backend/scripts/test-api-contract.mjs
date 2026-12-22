import assert from "node:assert/strict";
import { test } from "node:test";
import { errorProblems, specificationGaps } from "./api-contract.mjs";

const json = (schema) => ({ content: { "application/json": { schema } } });
const failure = json({ $ref: "#/components/schemas/Failure" });
const complete = () => ({
  components: { schemas: { Failure: { type: "object" } } },
  paths: {
    "/live": { get: { operationId: "live", summary: "Live", tags: ["system"], responses: { 200: json({ type: "object" }) } } },
    "/docs": { get: { responses: {} } },
    "/api/users/{id}": {
      patch: {
        operationId: "user.update", summary: "Update user", tags: ["user"], security: [{ bearer: [] }],
        parameters: [{ name: "id", in: "path" }], requestBody: json({ type: "object" }),
        responses: { 200: json({ type: "object" }), 400: failure, 401: failure, 404: failure, 429: failure, 500: failure, 503: failure },
      },
    },
  },
});

test("a complete document has no gaps, also with default errors", () => {
  assert.deepEqual(specificationGaps(complete()), []);
  const document = complete();
  document.paths["/api/users/{id}"].patch.responses = { 200: json({ type: "object" }), default: failure };
  assert.deepEqual(specificationGaps(document), []);
});

for (const [name, change, expected] of [
  ["summary", (operation) => delete operation.summary, "no summary"],
  ["tag", (operation) => { operation.tags = []; }, "no tag"],
  ["security", (operation) => delete operation.security, "no security requirement"],
  ["path parameter", (operation) => { operation.parameters = []; }, "path parameter id is not described"],
  ["body schema", (operation) => { operation.requestBody = json({}); }, "request body has no schema"],
  ["success schema", (operation) => { operation.responses[200] = {}; }, "200 has no schema"],
  ["outage status", (operation) => delete operation.responses[503], "503 is missing"],
  ["error schema", (operation) => { operation.responses[404] = {}; }, "404 has no schema"],
  ["operation ID", (operation) => { operation.operationId = "live"; }, "operationId is used twice"],
])
  test(`a missing or wrong ${name} is reported`, () => {
    const document = complete();
    change(document.paths["/api/users/{id}"].patch);
    assert.deepEqual(specificationGaps(document), [`PATCH /api/users/{id}: ${expected}`]);
  });

test("an event stream may describe its items", () => {
  const document = complete();
  document.paths["/api/users/{id}"].patch.responses[200] = { content: { "text/event-stream": { itemSchema: { type: "object" } } } };
  assert.deepEqual(specificationGaps(document), []);
});

test("a broken reference is reported", () => {
  const document = complete();
  delete document.components.schemas.Failure;
  assert(specificationGaps(document).includes("broken reference #/components/schemas/Failure"));
});

const reply = (status, body, headers = {}) =>
  ({ status, text: typeof body === "string" ? body : JSON.stringify(body), headers: new Headers({ "x-request-id": "1", ...headers }) });

test("good error responses pass", () => {
  assert.deepEqual(errorProblems(reply(404, { success: false, message: "Not found" }), [404]), []);
  assert.deepEqual(errorProblems(reply(400, { success: false, message: "Select a user from the list" }), [400]), []);
  assert.deepEqual(errorProblems(reply(401, { success: false, message: "Sign in" }, { "www-authenticate": "Bearer" }), [401]), []);
});

test("bad error responses are explained", () => {
  assert.deepEqual(errorProblems(reply(500, "<html>"), [404]), ["body is not JSON", "status 500 instead of 404"]);
  assert.deepEqual(errorProblems(reply(401, { success: false, message: "Sign in" }), [401]), ["401 without WWW-Authenticate"]);
  assert.deepEqual(errorProblems(reply(404, { detail: "x" }), [404]), ["body lacks success: false and message"]);
  assert.deepEqual(errorProblems(reply(500, { success: false, message: "SQLSTATE[42P01] SELECT a FROM b" }), [500]), ["body shows internals"]);
  assert.deepEqual(errorProblems({ ...reply(404, { success: false, message: "x" }), headers: new Headers() }, [404]), ["no X-Request-ID"]);
});
