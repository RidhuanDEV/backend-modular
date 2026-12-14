import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { objectRecord } from "../templates.js";
import type { FeatureId } from "../types.js";

function strings(input: unknown): string[] {
  if (!Array.isArray(input) || !input.every((item: unknown) => typeof item === "string"))
    throw new Error("Invalid Cargo profile data");
  return input;
}

export async function cargoProfile(source: string, features: readonly FeatureId[], storage: string) {
  const read = (file: string) => readFile(join(source, file), "utf8");
  const [manifest, lock, profiles] = await Promise.all([read("Cargo.toml"), read("Cargo.lock"), read("cargo-profiles.json")]);
  const index = objectRecord(JSON.parse(profiles), "Cargo profiles");
  if (createHash("sha256").update(manifest + lock).digest("hex") !== index.sha256)
    throw new Error("Cargo profiles are stale. Regenerate them with scripts/lock_profiles.py");
  const keys = strings(index.keys);
  const key = features.filter(id => keys.includes(id)).sort().join(",") + ":" + storage;
  const profile = objectRecord(objectRecord(index.profiles, "profiles")[key], key);
  const blocks = [...lock.split("[[package]]"), ...strings(index.extra)];
  if (typeof profile.manifest !== "string" || !Array.isArray(profile.blocks)) throw new Error("Invalid Cargo profile");
  const subset = profile.blocks.map((i: unknown) => {
    if (typeof i !== "number" || !Number.isInteger(i)) throw new Error("Invalid Cargo lock index");
    const block = blocks[i];
    if (block === undefined) throw new Error("Missing Cargo lock entry");
    return block;
  });
  return { manifest: profile.manifest, lock: subset.join("[[package]]") };
}

export function variants(text: string, active: readonly string[]): string {
  let section: string | undefined;
  const output: string[] = [];
  for (const line of text.split("\n")) {
    const tag = line.trim().match(/^(?:#|\/\/) @variant:([a-z0-9]+):(start|end)$/);
    if (tag) {
      const name = tag[1];
      if (!name || (tag[2] === "start" ? section !== undefined : section !== name))
        throw new Error("Invalid Rust variant nesting");
      section = tag[2] === "start" ? name : undefined;
    } else if (!section || active.includes(section)) output.push(line);
  }
  if (section) throw new Error("Unclosed Rust variant");
  return output.join("\n");
}

export function compose(text: string, database: "postgresql" | "mysql"): string {
  const mysql = database === "mysql";
  return text.replaceAll("__PROVIDER__", database)
    .replaceAll("__DB_PORT__", mysql ? "3306" : "5432")
    .replaceAll("__DB_VOLUME__", mysql ? "/var/lib/mysql" : "/var/lib/postgresql")
    .replaceAll("__DB_IMAGE__", mysql ? "mysql:8.4.13" : "postgres:18.7")
    .replaceAll("__DB_CHECK__", mysql ? "mysqladmin ping -h 127.0.0.1 --silent" : "pg_isready -h 127.0.0.1 -U backend -d backend");
}
