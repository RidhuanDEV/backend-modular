import { describe, expect, it } from "vitest";
import { endpoints, PERMISSIONS } from "../api/endpoints";
import * as schema from "../api/schemas";
import { can, navigation, safeRedirect } from "../navigation";
import { ID, ME } from "./backend";

const account = { email: "a@example.test", password: "Strict-pass-1" };

describe("request schemas", () => {
  it.each([
    ["an unknown field", schema.registration, { ...account, admin: true }],
    [
      "a short password",
      schema.registration,
      { ...account, password: "Ab1-x" },
    ],
    [
      "a password over 72 bytes",
      schema.registration,
      { ...account, password: "é".repeat(37) },
    ],
    [
      "an email without a domain",
      schema.credentials,
      { ...account, email: "a" },
    ],
    [
      "a long email",
      schema.credentials,
      { ...account, email: `${"a".repeat(250)}@b.test` },
    ],
    ["a blank name", schema.roleName, { name: "  " }],
    ["a long name", schema.roleName, { name: "n".repeat(65) }],
    ["no permissions", schema.roleGrants, { permissionIds: [] }],
    ["a repeated permission", schema.roleGrants, { permissionIds: [ID, ID] }],
    ["a page below one", schema.userListQuery, { page: 0, limit: 10 }],
    ["a large page", schema.userListQuery, { page: 1, limit: 101 }],
    [
      "an unknown sort column",
      schema.userListQuery,
      { page: 1, limit: 10, sortBy: "password" },
    ],
  ])("refuses %s", (_case, target, value) => {
    expect(target.safeParse(value).success).toBe(false);
  });

  it("normalizes the email like the backend", () => {
    const input = { ...account, email: "  A@Example.TEST " };
    expect(schema.credentials.parse(input).email).toBe("a@example.test");
  });

  it("lets an older account sign in with a long password", () => {
    const input = { ...account, password: "x".repeat(100) };
    expect(schema.credentials.safeParse(input).success).toBe(true);
  });
  // @feature:notifications:start

  it.each(["a\r\nBcc: b", "t".repeat(161), "   "])(
    "refuses the notification title %j",
    (title) => {
      const value = { recipientId: ID, title, body: "Body" };
      expect(schema.newNotification.safeParse(value).success).toBe(false);
    },
  );
  // @feature:notifications:end
});

interface Summary {
  readonly method: string;
  readonly path: string;
  readonly resource: string;
  readonly changes: readonly string[];
}

describe("endpoint registry", () => {
  const all = Object.values(endpoints).flatMap((group) =>
    Object.values<Summary>(group),
  );

  it("lists each method and path once", () => {
    const names = all.map((item) => `${item.method} ${item.path}`);
    expect(new Set(names).size).toBe(names.length);
  });

  it("refreshes something after every write to shared data", () => {
    const silent = all.filter(
      (item) =>
        item.method !== "GET" &&
        // @feature:uploads:start
        item.resource !== "uploads" &&
        // @feature:uploads:end
        item.resource !== "session" &&
        item.changes.length === 0,
    );
    expect(silent).toEqual([]);
  });
});

describe("navigation", () => {
  it("shows a page only with its permission", () => {
    const member = { ...ME, permissions: [] };
    expect(can(ME, PERMISSIONS.users)).toBe(true);
    expect(can(member, PERMISSIONS.users)).toBe(false);
    expect(navigation.some((item) => can(member, item.access))).toBe(true);
  });

  it.each(["//evil.test", "https://evil.test", "/\\evil.test", "/login", 1])(
    "does not redirect to %j",
    (target) => {
      expect(safeRedirect(target)).toBe("/");
    },
  );

  it("redirects to a local page", () => {
    expect(safeRedirect("/users?page=2")).toBe("/users?page=2");
  });
});
