export const PERMISSION_GROUPS = {
  USER: {
    MANAGE: "manage_users",
  },
  ROLE: {
    MANAGE: "manage_roles",
  },
  PERMISSION: {
    MANAGE: "manage_permissions",
  },
  // @feature:uploads:start
  UPLOAD: {
    MANAGE: "manage_uploads",
  },
  // @feature:uploads:end
  // @feature:notifications:start
  NOTIFICATION: {
    MANAGE: "manage_notifications",
  },
  // @feature:notifications:end
} as const;

type PermissionGroups = typeof PERMISSION_GROUPS;

export type PermissionName = {
  [K in keyof PermissionGroups]: PermissionGroups[K][keyof PermissionGroups[K]];
}[keyof PermissionGroups];

export const USER_PERMISSIONS = PERMISSION_GROUPS.USER;
export const ROLE_PERMISSIONS = PERMISSION_GROUPS.ROLE;
export const PERMISSION_PERMISSIONS = PERMISSION_GROUPS.PERMISSION;
// @feature:uploads:start
export const UPLOAD_PERMISSIONS = PERMISSION_GROUPS.UPLOAD;
// @feature:uploads:end
// @feature:notifications:start
export const NOTIFICATION_PERMISSIONS = PERMISSION_GROUPS.NOTIFICATION;
// @feature:notifications:end
