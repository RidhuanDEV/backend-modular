import type { Request, Response, NextFunction } from "express";
import { verifyToken } from "./jwt.service.js";
import { HttpError } from "../errors/http-error.js";
import { prisma } from "../../config/prisma.js";
// @feature:redis:start
import { requiresLiveAccess, userAccess } from "../cache/access-cache.js";
// @feature:redis:end

interface ActiveUser {
  email: string;
  // @feature:rbac:start
  roleId: string;
  // @feature:rbac:end
}

async function loadActiveUser(id: string): Promise<ActiveUser | null> {
  const user = await prisma.user.findUnique({
    where: { id },
    select: {
      email: true,
      // @feature:rbac:start
      roleId: true,
      // @feature:rbac:end
      deletedAt: true,
    },
  });
  if (user === null || user.deletedAt !== null) return null;
  return {
    email: user.email,
    // @feature:rbac:start
    roleId: user.roleId,
    // @feature:rbac:end
  };
}
const activeUsers = { find: loadActiveUser };
// @feature:redis:start
activeUsers.find = (id) =>
  requiresLiveAccess()
    ? loadActiveUser(id)
    : userAccess.get(id, () => loadActiveUser(id));
// @feature:redis:end

/**
 * Signature and claims only, no database access. Runs before the per-user rate
 * limiter so throttling happens before any query is made for the request.
 */
export function verifyAccessToken(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    next(HttpError.unauthorized("Missing or invalid authorization header"));
    return;
  }
  try {
    req.user = verifyToken(header.slice(7));
    next();
  } catch {
    next(HttpError.unauthorized("Invalid or expired token"));
  }
}

/**
 * The token proves identity only. Activity and role come from the database, or from
 * the access cache that every change clears, so a deleted user or a role change takes
 * effect on the next request, not when the token expires.
 */
export async function requireActiveUser(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  if (!req.user) {
    next(HttpError.unauthorized("Authentication required"));
    return;
  }
  try {
    const user = await activeUsers.find(req.user.id);
    if (user === null) {
      next(HttpError.unauthorized("User account is inactive or deleted"));
      return;
    }
    req.user = {
      ...req.user,
      email: user.email,
      // @feature:rbac:start
      roleId: user.roleId,
      // @feature:rbac:end
    };
    next();
  } catch (err) {
    next(err);
  }
}
