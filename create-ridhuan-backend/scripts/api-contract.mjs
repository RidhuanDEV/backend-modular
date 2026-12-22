// Checks a running backend's OpenAPI document and its error responses.
// Every backend must describe each operation fully and refuse bad requests the same way.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const methods = ["get", "post", "put", "patch", "delete"];
const publicPaths = /^\/(health|live|ready)$|^\/api\/(auth\/(login|register|refresh|logout)|catalog\/)/;
const missingId = "11111111-1111-4111-8111-111111111111";

/** Returns one line per gap in the document. The documentation pages themselves are skipped. */
export function specificationGaps(document) {
  const gaps = [];
  const resolveReference = (value) => {
    let current = value;
    for (let depth = 0; current?.$ref !== undefined && depth < 20; depth++)
      current = current.$ref.slice(2).split("/").reduce(
        (node, key) => node?.[key.replaceAll("~1", "/").replaceAll("~0", "~")], document);
    return current;
  };
  // Event streams may describe each event with itemSchema (OpenAPI 3.2) instead of schema.
  const described = (holder) => {
    const media = Object.values(resolveReference(holder)?.content ?? {});
    return media.length > 0 && media.every(({ schema, itemSchema }) => Object.keys(resolveReference(schema ?? itemSchema) ?? {}).length > 0);
  };
  for (const [, reference] of JSON.stringify(document).matchAll(/"\$ref":"([^"]+)"/g))
    if (resolveReference({ $ref: reference }) === undefined) gaps.push(`broken reference ${reference}`);

  const seen = new Set();
  for (const [path, item] of Object.entries(document.paths ?? {})) {
    if (path.startsWith("/docs")) continue;
    for (const method of methods) {
      const operation = item[method];
      if (!operation) continue;
      const need = (condition, problem) => { if (!condition) gaps.push(`${method.toUpperCase()} ${path}: ${problem}`); };
      const responses = operation.responses ?? {};
      const documents = (status) => responses[status] ?? responses.default;
      const parameters = [...(item.parameters ?? []), ...(operation.parameters ?? [])].map(resolveReference);

      need(operation.operationId, "no operationId");
      need(!seen.has(operation.operationId), "operationId is used twice");
      seen.add(operation.operationId);
      need(operation.summary, "no summary");
      need(operation.tags?.length, "no tag");
      for (const [, name] of path.matchAll(/\{(\w+)\}/g))
        need(parameters.some((entry) => entry?.in === "path" && entry.name === name), `path parameter ${name} is not described`);

      const secured = (operation.security ?? document.security ?? []).some((rule) => Object.keys(rule).length > 0);
      need(secured !== publicPaths.test(path), secured ? "public route asks for a token" : "no security requirement");
      if (operation.requestBody) need(described(operation.requestBody), "request body has no schema");
      else need(!["post", "put"].includes(method), "no request body");

      const successes = Object.keys(responses).filter((status) => status.startsWith("2"));
      need(successes.length > 0, "no success response");
      for (const status of successes)
        if (status !== "204") need(described(responses[status]), `${status} has no schema`);
      if (path.startsWith("/api/")) {
        need(documents(429), "429 is missing");
        need(documents(500), "500 is missing");
        need(documents(503), "503 is missing");
        if (secured) need(documents(401), "401 is missing");
        if (operation.requestBody) need(documents(400) ?? documents(422), "400 or 422 is missing");
        if (path.includes("{")) need(documents(404), "404 is missing");
      }
      for (const [status, response] of Object.entries(responses))
        if (/^([45]|default)/.test(status)) need(described(response), `${status} has no schema`);
    }
  }
  return gaps;
}

const internals = /\bSELECT\b.+\bFROM\b|\bINSERT INTO\b|SQLSTATE|[Pp]risma|[Hh]ibernate|sqlalchemy|[Nn]pgsql|\n\s+at |Traceback/;

/** Returns what is wrong with one error response. */
export function errorProblems({ status, headers, text }, expected) {
  const problems = [];
  let body;
  try { body = JSON.parse(text); } catch { problems.push("body is not JSON"); }
  if (!expected.includes(status)) problems.push(`status ${status} instead of ${expected.join(" or ")}`);
  if (body && (body.success !== false || typeof body.message !== "string" || !body.message))
    problems.push("body lacks success: false and message");
  if (!headers.get("x-request-id")) problems.push("no X-Request-ID");
  if (status === 401 && !headers.get("www-authenticate")) problems.push("401 without WWW-Authenticate");
  if (internals.test(text)) problems.push("body shows internals");
  return problems;
}

export async function verifyApiContract({ id: template, baseURL, credentials }) {
  const send = async (method, path, { body, raw, type = "application/json", token, streamed = false } = {}) => {
    const payload = raw ?? (body === undefined ? undefined : JSON.stringify(body));
    const response = await fetch(baseURL + path, {
      method,
      headers: {
        connection: "close",
        ...(payload === undefined ? {} : { "content-type": type }),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      // A stream is sent in chunks, without Content-Length.
      ...(streamed ? { body: new Blob([payload]).stream(), duplex: "half" } : { body: payload }),
      signal: AbortSignal.timeout(10_000),
    });
    return { status: response.status, headers: response.headers, text: await response.text() };
  };
  // A server may close the connection before it has read a large body, and the client then loses the answer.
  const sendLarge = async (...request) => {
    for (let attempt = 1; ; attempt++)
      try { return await send(...request); } catch (error) { if (attempt === 5) throw error; }
  };
  const document = await send("GET", "/docs/openapi.json");
  assert.equal(document.status, 200, `${template}: /docs/openapi.json returned ${document.status}`);
  const problems = specificationGaps(JSON.parse(document.text));
  const page = await send("GET", "/docs");
  if (page.status !== 200) problems.push(`/docs returned ${page.status}`);

  const login = await send("POST", "/api/auth/login", { body: credentials });
  assert.equal(login.status, 200, `${template}: administrator login returned ${login.status}`);
  const { token } = JSON.parse(login.text).data;
  // Above the largest JSON limit of any backend: Rust allows 2 MiB, the others at most 1 MiB.
  const large = JSON.stringify({ email: credentials.email, password: "x".repeat(2_200_000) });
  for (const [name, expected, method, path, options] of [
    // Spring Boot asks for a token before it reveals whether a route exists.
    ["unknown route", [404, 401], "GET", "/api/missing-route"],
    ["unknown route with a token", [404], "GET", "/api/missing-route", { token }],
    ["wrong method", [404, 405], "PUT", "/api/auth/login", { body: {} }],
    ["broken JSON", [400, 422], "POST", "/api/auth/login", { raw: "{" }],
    ["wrong media type", [400, 415, 422], "POST", "/api/auth/login", { raw: "x", type: "text/plain" }],
    ["no token", [401], "GET", "/api/users"],
    ["invalid token", [401], "GET", "/api/users", { token: "a.b.c" }],
    ["wrong password", [401], "POST", "/api/auth/login", { body: { ...credentials, password: "Wrong-pass-12345" } }],
    ["missing user", [404], "GET", `/api/users/${missingId}`, { token }],
  ])
    for (const problem of errorProblems(await send(method, path, options), expected)) problems.push(`${name}: ${problem}`);

  for (const [name, streamed] of [["body over the limit", false], ["body over the limit without a size", true]])
    for (const problem of errorProblems(await sendLarge("POST", "/api/auth/login", { raw: large, streamed }), [413]))
      problems.push(`${name}: ${problem}`);

  if (problems.length > 0) throw new Error(`${template} API contract:\n- ${problems.join("\n- ")}`);
  console.log(`${template}: OpenAPI document and error responses passed`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [template, baseURL] = process.argv.slice(2);
  const { CONTRACT_EMAIL, CONTRACT_PASSWORD } = process.env;
  if (!template || !baseURL || !CONTRACT_EMAIL || !CONTRACT_PASSWORD)
    throw new Error("Usage: CONTRACT_EMAIL=... CONTRACT_PASSWORD=... node api-contract.mjs <template> <base URL>");
  await verifyApiContract({ id: template, baseURL, credentials: { email: CONTRACT_EMAIL, password: CONTRACT_PASSWORD } });
}
