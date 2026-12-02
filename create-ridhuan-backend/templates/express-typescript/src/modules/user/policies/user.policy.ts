import type { JwtUserPayload } from "../../../types/index.js";
import type { User } from "@prisma/client";
import { HttpError } from "../../../core/errors/http-error.js";
// @feature:rbac:start
import { assertRoleWithinActor } from "../../../core/auth/privilege.js";
import type { Prisma } from "@prisma/client";
// @feature:rbac:end

/**
 * Resource-level authorization policy for User.
 *
 * Route-level RBAC (manage_users, etc.) is handled by
 * requirePermission() middleware. Use this class for ownership checks
 * or additional business rules that need the loaded resource.
 *
 * Throw HttpError.forbidden() to deny access, return void to allow.
 */
export class UserPolicy {
  canView(_user: JwtUserPayload, _resource?: User): void {
    // Add resource-level checks here if needed.
  }

  /** The assigned role may not carry permissions the actor lacks. */
  async canCreate(
    _user: JwtUserPayload,
    // @feature:rbac:start
    roleId: string,
    trx: Prisma.TransactionClient,
    // @feature:rbac:end
  ): Promise<void> {
    // @feature:rbac:start
    await assertRoleWithinActor(trx, _user.id, roleId);
    // @feature:rbac:end
  }

  /** The actor must outrank the target both before and after a role change. */
  async canUpdate(
    _user: JwtUserPayload,
    _resource: User,
    // @feature:rbac:start
    nextRoleId: string | undefined,
    trx: Prisma.TransactionClient,
    // @feature:rbac:end
  ): Promise<void> {
    // @feature:rbac:start
    await assertRoleWithinActor(trx, _user.id, _resource.roleId);
    if (nextRoleId !== undefined && nextRoleId !== _resource.roleId) {
      await assertRoleWithinActor(trx, _user.id, nextRoleId);
    }
    // @feature:rbac:end
  }

  async canDelete(
    user: JwtUserPayload,
    resource: User,
    // @feature:rbac:start
    trx: Prisma.TransactionClient,
    // @feature:rbac:end
  ): Promise<void> {
    if (user.id === resource.id) {
      throw HttpError.forbidden("You cannot delete your own account.");
    }
    // @feature:rbac:start
    await assertRoleWithinActor(trx, user.id, resource.roleId);
    // @feature:rbac:end
  }
}

export const userPolicy = new UserPolicy();
