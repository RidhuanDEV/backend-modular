import { lstat, readdir, realpath } from "node:fs/promises";
import { join } from "node:path";
export async function checkDestination(directory, allowed, prefix = "") {
  const info = await lstat(directory);
  if (!info.isDirectory() || await realpath(directory) !== directory)
    throw new Error("Expected an unlinked snapshot directory");
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const key = prefix + entry.name;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) await checkDestination(path, allowed, key + "/");
    else if (!entry.isFile() || !allowed.has(key) || (await lstat(path)).nlink !== 1)
      throw new Error("Review unexpected or linked snapshot entry before refreshing: " + key);
  }
}
