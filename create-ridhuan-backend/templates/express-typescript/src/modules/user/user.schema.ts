import { z } from "zod";
import { emailField, newPasswordField } from "../auth/auth.schema.js";
import { fieldsQuery } from "../../core/http/fields.js";
import {
  userSelectableFields,
  userSortableFields,
} from "./queries/user.query.js";

export const createUserSchema = z
  .object({
    email: emailField(),
    password: newPasswordField(),
    // @feature:rbac:start
    roleId: z.string().uuid("roleId must be a valid UUID"),
    // @feature:rbac:end
  })
  .strict();

export const updateUserSchema = z
  .object({
    email: emailField().optional(),
    // @feature:rbac:start
    roleId: z.string().uuid("roleId must be a valid UUID").optional(),
    // @feature:rbac:end
  })
  .strict();

export const userIdSchema = z.object({
  id: z.uuid(),
});

export const searchUserSchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(10),
    sortBy: z.enum(userSortableFields).optional(),
    orderBy: z.enum(["asc", "desc"]).optional(),
    search: z.string().max(255).optional(),
    fields: fieldsQuery(userSelectableFields),
  })
  .strict();
