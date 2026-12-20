import type { Request, Response, NextFunction } from "express";
import { HttpError } from "../errors/http-error.js";
import { prisma } from "../../config/prisma.js";
import type { PermissionName } from "../../constants/permissions.constants.js";
// @feature:redis:start
import { requiresLiveAccess, roleAccess } from "../cache/access-cache.js";
// @feature:redis:end

async function loadPermissions(roleId: string): Promise<string[]> {
  const grants = await prisma.rolePermission.findMany({
    where: { roleId },
    select: { permission: { select: { name: true } } },
  });
  return grants.map((grant) => grant.permission.name);
}
const permissions = { of: loadPermissions };
// @feature:redis:start
permissions.of = async (roleId) =>
  requiresLiveAccess()
    ? loadPermissions(roleId)
    : ((await roleAccess.get(roleId, () => loadPermissions(roleId))) ?? []);
// @feature:redis:end

export function requirePermission(permissionName: PermissionName) {
  return async (
    req: Request,
    _res: Response,
    next: NextFunction,
  ): Promise<void> => {
    const user = req.user;

    if (!user) {
      next(HttpError.unauthorized("Authentication required"));
      return;
    }

    try {
      const granted = await permissions.of(user.roleId);

      if (!granted.includes(permissionName)) {
        next(HttpError.forbidden(`Missing permission: ${permissionName}`));
        return;
      }

      next();
    } catch (err) {
      next(err);
    }
  };
}
