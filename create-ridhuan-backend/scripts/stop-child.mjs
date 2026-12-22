import { command } from "../dist/process.js";

const wait = (closed, ms) => {
  let timer;
  return Promise.race([
    closed.then(() => true),
    new Promise(resolve => { timer = setTimeout(resolve, ms, false); }),
  ]).finally(() => clearTimeout(timer));
};

/**
 * Stops a child process and reports how: "exited", "graceful", "killed" or "stuck".
 * A child left running keeps its output pipes open, and Node then never exits.
 */
export async function stopChild(child, graceMs = 35_000, killMs = 5_000) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return "exited";
  const closed = new Promise(resolve => child.once("close", resolve));
  if (process.platform === "win32") command("taskkill", ["/PID", String(child.pid), "/T", "/F"], process.cwd());
  else child.kill("SIGTERM");
  if (await wait(closed, graceMs)) return "graceful";
  child.kill("SIGKILL");
  if (await wait(closed, killMs)) return "killed";
  // A grandchild may still hold the pipes. Let go so this process can finish.
  child.stdout?.destroy();
  child.stderr?.destroy();
  child.unref();
  return "stuck";
}
