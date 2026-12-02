import { z } from "zod";

// @feature:auth:start
const instant = z.iso.datetime({ offset: true });
export const userCacheSchema = z.object({
  id: z.string(),
  email: z.email(),
  // @feature:rbac:start
  roleId: z.string(),
  role: z
    .object({
      id: z.string(),
      name: z.string(),
      permissions: z
        .array(z.object({ id: z.string(), name: z.string() }))
        .optional(),
    })
    .optional(),
  // @feature:rbac:end
  createdAt: instant,
  updatedAt: instant,
});
// @feature:auth:end
export const paginationCacheSchema = z.object({
  page: z.number().int(),
  limit: z.number().int(),
  totalItems: z.number().int(),
  totalPages: z.number().int(),
  hasNextPage: z.boolean(),
  hasPrevPage: z.boolean(),
});
// @feature:auth:start
export const userListCacheSchema = z.object({
  data: z.array(userCacheSchema),
  meta: paginationCacheSchema,
});
// @feature:auth:end
// @feature:rbac:start
export const permissionCacheSchema = z.object({
  id: z.string(),
  name: z.string(),
  createdAt: instant,
  updatedAt: instant,
});
export const roleCacheSchema = z.object({
  id: z.string(),
  name: z.string(),
  createdAt: instant,
  updatedAt: instant,
  permissions: z.array(
    z.object({
      roleId: z.string(),
      permissionId: z.string(),
      permission: permissionCacheSchema,
    }),
  ),
});
// @feature:rbac:end
