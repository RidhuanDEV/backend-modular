import type { QueryBuilderConfig } from "../../../core/database/query-builder.js";
import type { UserResponseDto } from "../dto/user-response.dto.js";

export const userSortableFields = ["createdAt", "updatedAt", "email"] as const;

/**
 * Query builder config for User.
 *
 * Use Prisma model field names here (camelCase).
 *
 * searchFields:    Model fields searched with `contains` when ?search= is provided.
 * sortableFields:  Allowlist of model fields valid for ?sortBy=. The request schema
 *                  refuses any other name.
 * filters:         Maps query-param key to model field + Prisma operator.
 * defaultIncludes: Eager-loaded relations to prevent N+1 queries.
 */
export const userQueryConfig: QueryBuilderConfig = {
  searchFields: ["email"],
  sortableFields: userSortableFields,
  filters: {},
  defaultIncludes: {
    // @feature:rbac:start
    role: {
      include: {
        permissions: {
          include: { permission: true },
        },
      },
    },
    // @feature:rbac:end
  },
};

/** Response fields a client may request with ?fields=. */
export const userSelectableFields: readonly (keyof UserResponseDto)[] = [
  "id",
  "email",
  // @feature:rbac:start
  "roleId",
  // @feature:rbac:end
];
