export const MODULES = {
  // @feature:auth:start
  AUTH: "auth",
  USER: "user",
  // @feature:auth:end
  // @feature:rbac:start
  ROLE: "role",
  PERMISSION: "permission",
  // @feature:rbac:end
  // @feature:uploads:start
  UPLOAD: "upload",
  // @feature:uploads:end
  // @feature:notifications:start
  NOTIFICATIONS: "notifications",
  // @feature:notifications:end
} as const;

export type ModuleName = keyof typeof MODULES extends never
  ? string
  : (typeof MODULES)[keyof typeof MODULES];

// @feature:auth:start
export const AUTH_MODULE = MODULES.AUTH;
export const USER_MODULE = MODULES.USER;
// @feature:auth:end
// @feature:rbac:start
export const ROLE_MODULE = MODULES.ROLE;
export const PERMISSION_MODULE = MODULES.PERMISSION;
// @feature:rbac:end
// @feature:uploads:start
export const UPLOAD_MODULE = MODULES.UPLOAD;
// @feature:uploads:end
// @feature:notifications:start
export const NOTIFICATIONS_MODULE = MODULES.NOTIFICATIONS;
// @feature:notifications:end
