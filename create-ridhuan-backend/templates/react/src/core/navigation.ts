import { PERMISSIONS, type Access } from "./api/endpoints";
import type { Profile } from "./api/schemas";

export interface NavigationItem {
  readonly path: string;
  readonly label: string;
  readonly access: Access;
}

export const navigation = [
  { path: "/", label: "Account", access: "session" },
  { path: "/users", label: "Users", access: PERMISSIONS.users },
  { path: "/roles", label: "Roles", access: PERMISSIONS.roles },
  {
    path: "/permissions",
    label: "Permissions",
    access: PERMISSIONS.permissions,
  },
  // @feature:notifications:start
  { path: "/notifications", label: "Notifications", access: "session" },
  // @feature:notifications:end
] as const satisfies readonly NavigationItem[];

/** Only decides what to show. The backend checks every request again. */
export function can(profile: Profile, access: Access): boolean {
  if (access === "public" || access === "session") {
    return true;
  }
  return profile.permissions.includes(access);
}

/** Accepts paths on this site only, so a crafted link cannot send users elsewhere. */
export function safeRedirect(target: unknown): string {
  const isLocal =
    typeof target === "string" &&
    /^\/(?![/\\])/.test(target) &&
    !target.startsWith("/login");
  return isLocal ? target : "/";
}
