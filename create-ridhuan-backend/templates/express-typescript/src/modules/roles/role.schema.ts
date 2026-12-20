import { z } from "zod";

export const createRoleSchema = z
  .object({
    name: z.string().trim().min(1).max(64),
  })
  .strict();

export const updateRoleSchema = z
  .object({
    name: z.string().trim().min(1).max(64).optional(),
  })
  .strict();

export const roleIdSchema = z.object({
  id: z.uuid(),
});

export const assignPermissionsSchema = z
  .object({
    permissionIds: z
      .array(z.uuid())
      .min(1)
      .refine(
        (ids) => new Set(ids).size === ids.length,
        "permissionIds must not repeat an id",
      ),
  })
  .strict();

export type CreateRoleDto = z.infer<typeof createRoleSchema>;
export type UpdateRoleDto = z.infer<typeof updateRoleSchema>;
export type AssignPermissionsDto = z.infer<typeof assignPermissionsSchema>;
