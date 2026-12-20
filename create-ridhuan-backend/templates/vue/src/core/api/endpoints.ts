import { z } from "zod";
import * as schema from "./schemas";

export const PERMISSIONS = {
  users: "manage_users",
  roles: "manage_roles",
  permissions: "manage_permissions",
  // @feature:notifications:start
  notifications: "manage_notifications",
  // @feature:notifications:end
  // @feature:uploads:start
  uploads: "manage_uploads",
  // @feature:uploads:end
} as const;

type PermissionName = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];
/** `session` needs a signed-in user. A permission name also needs that grant. */
export type Access = "public" | "session" | PermissionName;

/** What each cached resource holds. Query keys start with its name. */
interface Resources {
  readonly session: schema.Profile;
  readonly users: schema.User;
  readonly roles: schema.Role;
  readonly permissions: schema.Permission;
  // @feature:notifications:start
  readonly notifications: schema.Notification;
  // @feature:notifications:end
  // @feature:uploads:start
  readonly uploads: schema.UploadedFile;
  // @feature:uploads:end
}
export type Resource = keyof Resources;

type Method = "GET" | "POST" | "PATCH" | "DELETE";

export interface Endpoint<
  Path extends string,
  Body extends z.ZodType,
  Query extends z.ZodType,
  Data extends z.ZodType,
> {
  readonly method: Method;
  readonly path: Path;
  readonly access: Access;
  readonly resource: Resource;
  readonly body: Body;
  readonly query: Query;
  readonly data: Data;
  /** Cached resources that a successful write makes outdated. */
  readonly changes: readonly Resource[];
  // @feature:uploads:start
  /** Sends the body as multipart form data. */
  readonly multipart?: boolean;
  // @feature:uploads:end
}

/** Checks the definition and keeps its exact types. */
function define<
  const Path extends `/api/${string}`,
  Body extends z.ZodType,
  Query extends z.ZodType,
  Data extends z.ZodType,
>(
  endpoint: Endpoint<Path, Body, Query, Data>,
): Endpoint<Path, Body, Query, Data> {
  return endpoint;
}

const reads = {
  method: "GET",
  body: schema.none,
  changes: [],
} as const;

/**
 * Every request the interface can make. Each entry matches one endpoint in the
 * backend's registry. Add an endpoint here before calling it.
 */
export const endpoints = {
  session: {
    register: define({
      method: "POST",
      path: "/api/auth/register",
      access: "public",
      resource: "session",
      body: schema.registration,
      query: schema.none,
      data: schema.saved,
      changes: ["users"],
    }),
    login: define({
      method: "POST",
      path: "/api/auth/login",
      access: "public",
      resource: "session",
      body: schema.credentials,
      query: schema.none,
      data: schema.accessToken,
      changes: [],
    }),
    // The refresh token travels in an httpOnly cookie, so the body stays empty.
    refresh: define({
      method: "POST",
      path: "/api/auth/refresh",
      access: "public",
      resource: "session",
      body: z.strictObject({}),
      query: schema.none,
      data: schema.accessToken,
      changes: [],
    }),
    logout: define({
      method: "POST",
      path: "/api/auth/logout",
      access: "public",
      resource: "session",
      body: z.strictObject({}),
      query: schema.none,
      data: schema.ignored,
      changes: [],
    }),
    me: define({
      ...reads,
      path: "/api/auth/me",
      access: "session",
      resource: "session",
      query: schema.none,
      data: schema.profile,
    }),
  },
  users: {
    list: define({
      ...reads,
      path: "/api/users",
      access: PERMISSIONS.users,
      resource: "users",
      query: schema.userListQuery,
      data: z.array(schema.user),
    }),
    create: define({
      method: "POST",
      path: "/api/users",
      access: PERMISSIONS.users,
      resource: "users",
      body: schema.newUser,
      query: schema.none,
      data: schema.saved,
      changes: ["users"],
    }),
    update: define({
      method: "PATCH",
      path: "/api/users/{id}",
      access: PERMISSIONS.users,
      resource: "users",
      body: schema.userChanges,
      query: schema.none,
      data: schema.ignored,
      changes: ["users", "session"],
    }),
    remove: define({
      method: "DELETE",
      path: "/api/users/{id}",
      access: PERMISSIONS.users,
      resource: "users",
      body: schema.none,
      query: schema.none,
      data: schema.ignored,
      changes: ["users"],
    }),
  },
  roles: {
    list: define({
      ...reads,
      path: "/api/roles",
      access: PERMISSIONS.roles,
      resource: "roles",
      query: schema.pageQuery,
      data: z.array(schema.role),
    }),
    create: define({
      method: "POST",
      path: "/api/roles",
      access: PERMISSIONS.roles,
      resource: "roles",
      body: schema.roleName,
      query: schema.none,
      data: schema.saved,
      changes: ["roles"],
    }),
    rename: define({
      method: "PATCH",
      path: "/api/roles/{id}",
      access: PERMISSIONS.roles,
      resource: "roles",
      body: schema.roleName,
      query: schema.none,
      data: schema.ignored,
      changes: ["roles", "users"],
    }),
    remove: define({
      method: "DELETE",
      path: "/api/roles/{id}",
      access: PERMISSIONS.roles,
      resource: "roles",
      body: schema.none,
      query: schema.none,
      data: schema.ignored,
      changes: ["roles"],
    }),
    grant: define({
      method: "POST",
      path: "/api/roles/{id}/permissions",
      access: PERMISSIONS.roles,
      resource: "roles",
      body: schema.roleGrants,
      query: schema.none,
      data: schema.ignored,
      changes: ["roles", "session"],
    }),
  },
  permissions: {
    list: define({
      ...reads,
      path: "/api/permissions",
      access: PERMISSIONS.permissions,
      resource: "permissions",
      query: schema.pageQuery,
      data: z.array(schema.permission),
    }),
    create: define({
      method: "POST",
      path: "/api/permissions",
      access: PERMISSIONS.permissions,
      resource: "permissions",
      body: schema.permissionName,
      query: schema.none,
      data: schema.saved,
      // The backend also grants it to every role that manages permissions.
      changes: ["permissions", "roles", "session"],
    }),
    rename: define({
      method: "PATCH",
      path: "/api/permissions/{id}",
      access: PERMISSIONS.permissions,
      resource: "permissions",
      body: schema.permissionName,
      query: schema.none,
      data: schema.ignored,
      changes: ["permissions", "roles", "session"],
    }),
    remove: define({
      method: "DELETE",
      path: "/api/permissions/{id}",
      access: PERMISSIONS.permissions,
      resource: "permissions",
      body: schema.none,
      query: schema.none,
      data: schema.ignored,
      changes: ["permissions", "roles", "session"],
    }),
  },
  // @feature:notifications:start
  notifications: {
    list: define({
      ...reads,
      path: "/api/notifications",
      access: "session",
      resource: "notifications",
      query: schema.none,
      data: z.array(schema.notification),
    }),
    send: define({
      method: "POST",
      path: "/api/notifications",
      access: PERMISSIONS.notifications,
      resource: "notifications",
      body: schema.newNotification,
      query: schema.none,
      data: schema.saved,
      changes: ["notifications"],
    }),
    read: define({
      method: "PATCH",
      path: "/api/notifications/{id}/read",
      access: "session",
      resource: "notifications",
      body: schema.none,
      query: schema.none,
      data: schema.ignored,
      changes: ["notifications"],
    }),
    /** Server-sent events. Read it with `followNotifications`. */
    stream: define({
      ...reads,
      path: "/api/notifications/stream",
      access: "session",
      resource: "notifications",
      query: schema.none,
      data: schema.ignored,
    }),
  },
  // @feature:notifications:end
  // @feature:uploads:start
  uploads: {
    create: define({
      method: "POST",
      path: "/api/upload",
      access: PERMISSIONS.uploads,
      resource: "uploads",
      body: schema.newFile,
      query: schema.none,
      data: schema.uploadedFile,
      changes: [],
      multipart: true,
    }),
  },
  // @feature:uploads:end
} as const;
