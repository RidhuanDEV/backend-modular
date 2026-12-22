import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { test } from "node:test";
import { stopChild } from "./stop-child.mjs";

const posixOnly = process.platform === "win32" ? "Windows always ends the process tree by force" : false;

async function start(source) {
  const child = spawn(process.execPath, ["-e", source + ';console.log("ready");setTimeout(()=>{},20000)'], { stdio: ["ignore", "pipe", "pipe"] });
  await once(child.stdout, "data");
  return child;
}

test("a cooperative child stops within the grace period", { timeout: 10_000 }, async () => {
  const child = await start("");
  assert.equal(await stopChild(child, 5_000), "graceful");
  assert.equal(await stopChild(child), "exited");
});

test("a child that ignores SIGTERM is killed", { timeout: 10_000, skip: posixOnly }, async () => {
  const child = await start('process.on("SIGTERM",()=>{})');
  assert.equal(await stopChild(child, 300), "killed");
  assert.equal(child.signalCode, "SIGKILL");
});

test("a grandchild holding the pipes does not block the caller", { timeout: 10_000, skip: posixOnly }, async () => {
  const child = await start('process.on("SIGTERM",()=>{});require("child_process").spawn("sleep",["8"],{stdio:"inherit"})');
  assert.equal(await stopChild(child, 300, 300), "stuck");
});

test("a missing child needs no work", async () => assert.equal(await stopChild(undefined), "exited"));
