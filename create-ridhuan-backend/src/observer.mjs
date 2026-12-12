// Standalone Node.js pilot. It has no application DB access or mail transport.
import { createHmac, timingSafeEqual, randomInt } from "node:crypto";
import { mkdir, lstat, realpath } from "node:fs/promises";
import { createServer } from "node:http";
import { isAbsolute, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

const route = "/v1/notification-observations";
const hex = /^[a-f0-9]{64}$/;
const log = fields => process.stdout.write(JSON.stringify(fields) + "\n");

async function readBounded(input, limit) {
  const chunks = [];
  let length = 0;
  for await (const chunk of input) {
    length += chunk.length;
    if (length > limit) throw new Error("Input too large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function mac(key, message) {
  return createHmac("sha256", key).update(message).digest("hex");
}

function signature(key, timestamp, body) {
  return mac(key, "POST\n" + route + "\n" + timestamp + "\n" + body);
}

export function observations(page, key) {
  if (!Array.isArray(page?.data) || page.data.length > 100) throw new Error("Expected one notification page");
  return page.data.map(item => {
    if (typeof item?.id !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(item.id))
      throw new Error("Invalid notification ID");
    return { type: "notification.observed.v1", id: mac(key, "notification-id\n" + item.id) };
  });
}

async function receive(req, key, inbox) {
  if (req.method !== "POST" || req.url !== route) return 404;
  if (req.headers["content-type"] !== "application/json") return 415;
  const timestamp = req.headers["x-sent-at"];
  const proof = req.headers["x-observer-signature"];
  if (typeof timestamp !== "string" || !/^\d{13}$/.test(timestamp) || Math.abs(Date.now() - Number(timestamp)) > 30000 ||
      typeof proof !== "string" || !hex.test(proof)) return 401;
  let body;
  try { body = await readBounded(req, 512); } catch { return 413; }
  if (!timingSafeEqual(Buffer.from(proof), Buffer.from(signature(key, timestamp, body)))) return 401;
  let event;
  try { event = JSON.parse(body); } catch { return 400; }
  if (event?.type !== "notification.observed.v1" || typeof event.id !== "string" ||
      !hex.test(event.id) || Object.keys(event).length !== 2) return 422;

  // The atomic directory entry is the entire observation and replay checkpoint.
  const marker = join(inbox, event.id);
  try {
    await mkdir(marker, { mode: 0o700 });
    return 201;
  } catch (error) {
    if (error.code === "EEXIST" && (await lstat(marker)).isDirectory()) return 204;
    return 503;
  }
}

export async function observer(key, inbox) {
  if (!inbox || !isAbsolute(inbox) || await realpath(inbox) !== resolve(inbox) ||
      !(await lstat(inbox)).isDirectory() || resolve(inbox, "..") === resolve(inbox))
    throw new Error("Provide a dedicated absolute inbox directory");
  const server = createServer({ requestTimeout: 5000, headersTimeout: 3000, connectionsCheckingInterval: 1000 }, async (req, res) => {
    const start = Date.now();
    const status = await receive(req, key, inbox).catch(() => 503);
    res.writeHead(status, { "cache-control": "no-store", connection: "close" }).end();
    log({ event: "observation", status, elapsedMs: Date.now() - start });
  });
  server.maxConnections = 32;
  return server;
}

export async function send(event, key, port) {
  const body = JSON.stringify(event);
  for (let attempt = 0; attempt < 3; attempt++) {
    const timestamp = String(Date.now());
    const response = await fetch("http://127.0.0.1:" + port + route, {
      method: "POST", body, redirect: "error", signal: AbortSignal.timeout(2000),
      headers: { "content-type": "application/json", "x-sent-at": timestamp,
        "x-observer-signature": signature(key, timestamp, body) },
    }).catch(() => undefined);
    if (response) {
      await response.body?.cancel();
      if (response.status === 201 || response.status === 204) return response.status;
      if (response.status < 500) throw new Error("Observation refused");
    }
    if (attempt < 2) await delay(randomInt(100 * 2 ** attempt));
  }
  throw new Error("Observer unavailable");
}

async function main() {
  const key = process.env.OBSERVER_KEY;
  const port = Number(process.env.OBSERVER_PORT ?? 8787);
  if (!key || !hex.test(key) || new Set(key).size < 8 ||
      !Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("Invalid configuration");
  if (process.argv[2] === "serve") {
    const server = await observer(key, process.env.OBSERVER_INBOX);
    server.on("error", () => { log({ event: "listen-failed" }); process.exitCode = 1; });
    server.listen(port, "127.0.0.1", () => log({ event: "listening", port }));
    const stop = () => {
      server.close();
      setTimeout(() => server.closeAllConnections(), 5500).unref();
    };
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
  } else if (process.argv[2] === "compare") {
    const page = JSON.parse(await readBounded(process.stdin, 2 * 1024 * 1024));
    const events = observations(page, key);
    let recorded = 0;
    for (const event of events) if (await send(event, key, port) === 201) recorded++;
    log({ observed: events.length, recorded, duplicate: events.length - recorded });
  } else throw new Error("Expected serve or compare");
}

if (process.argv[1] && pathToFileURL(await realpath(process.argv[1])).href === import.meta.url) {
  main().catch(() => {
    process.stderr.write("Observation failed. Check configuration, service status and authorized input. Replay the same page after recovery.\n");
    process.exitCode = 1;
  });
}
