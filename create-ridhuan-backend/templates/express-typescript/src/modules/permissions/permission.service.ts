import { PermissionRepository } from "./permission.repository.js";
import { prisma } from "../../config/prisma.js";
import { HttpError } from "../../core/errors/http-error.js";
// @feature:redis:start
import { cacheService } from "../../core/cache/cache.service.js";
import { roleAccess } from "../../core/cache/access-cache.js";
import { permissionCacheSchema } from "../../core/cache/cache-schemas.js";
import { z } from "zod";
import { ROLE_MODULE, USER_MODULE } from "../../constants/modules.constants.js";
// @feature:redis:end
// @feature:audit:start
import { auditService } from "../../core/audit/audit.service.js";
import { AuditAction } from "../../constants/audit.constants.js";
// @feature:audit:end
// @feature:redis || audit:start
import { PERMISSION_MODULE } from "../../constants/modules.constants.js";
// @feature:redis || audit:end
import type {
  CreatePermissionDto,
  UpdatePermissionDto,
} from "./permission.schema.js";
import type { JwtUserPayload } from "../../types/index.js";
import {
  SYSTEM_PERMISSIONS,
  assertNotSystemName,
  assertPermissionsWithinActor,
  grantToPermissionManagers,
} from "../../core/auth/privilege.js";

const repository = new PermissionRepository();
// @feature:redis:start
const CACHE_PREFIX = PERMISSION_MODULE;
// @feature:redis:end

export class PermissionService {
  async findAll() {
    // @feature:redis:start
    const cacheKey = `${CACHE_PREFIX}:list`;
    const cached = await cacheService.get(
      cacheKey,
      z.array(permissionCacheSchema),
    );
    if (cached) return cached;
    // @feature:redis:end

    const permissions = await repository.findAll();
    // @feature:redis:start
    await cacheService.set(cacheKey, permissions, 300);
    // @feature:redis:end
    return permissions;
  }

  async findById(id: string) {
    // @feature:redis:start
    const cacheKey = `${CACHE_PREFIX}:${id}`;
    const cached = await cacheService.get(cacheKey, permissionCacheSchema);
    if (cached) return cached;
    // @feature:redis:end

    const permission = await repository.findById(id);
    if (!permission) throw HttpError.notFound("Permission not found");

    // @feature:redis:start
    await cacheService.set(cacheKey, permission, 300);
    // @feature:redis:end
    return permission;
  }

  async create(
    dto: CreatePermissionDto,
    _user: JwtUserPayload,
    _requestId?: string,
  ) {
    assertNotSystemName(SYSTEM_PERMISSIONS, "permission", dto.name);
    const existing = await repository.findByName(dto.name);
    if (existing)
      throw HttpError.conflict(`Permission '${dto.name}' already exists`);

    const permission = await prisma.$transaction(async (tx) => {
      const created = await repository.create(dto, tx);
      await grantToPermissionManagers(tx, created.id);

      // @feature:audit:start
      await auditService.persist({
        action: AuditAction.CREATE,
        module: PERMISSION_MODULE,
        entityId: created.id,
        userId: _user.id,
        after: created,
        requestId: _requestId,
        trx: tx,
      });
      // @feature:audit:end

      return created;
    });

    // @feature:redis:start
    await roleAccess.clear();
    await cacheService.invalidatePattern(`${CACHE_PREFIX}:*`);
    await cacheService.invalidatePattern(`${ROLE_MODULE}:*`);
    await cacheService.invalidatePattern("permissions:*");
    await cacheService.invalidatePattern(`${USER_MODULE}:*`);
    // @feature:redis:end
    return permission;
  }

  async update(
    id: string,
    dto: UpdatePermissionDto,
    user: JwtUserPayload,
    _requestId?: string,
  ) {
    assertNotSystemName(SYSTEM_PERMISSIONS, "permission", dto.name);
    if (dto.name) {
      const existing = await repository.findByName(dto.name);
      if (existing && existing.id !== id) {
        throw HttpError.conflict(`Permission '${dto.name}' already exists`);
      }
    }

    const permission = await prisma.$transaction(async (tx) => {
      const existingPermission = await repository.findById(id, tx);
      if (!existingPermission) throw HttpError.notFound("Permission not found");
      assertNotSystemName(
        SYSTEM_PERMISSIONS,
        "permission",
        existingPermission.name,
      );
      await assertPermissionsWithinActor(tx, user.id, [id]);
      const updated = await repository.update(id, dto, tx);
      if (!updated) throw HttpError.notFound("Permission not found");

      // @feature:audit:start
      await auditService.persist({
        action: AuditAction.UPDATE,
        module: PERMISSION_MODULE,
        entityId: id,
        userId: user.id,
        before: existingPermission,
        after: updated,
        requestId: _requestId,
        trx: tx,
      });
      // @feature:audit:end

      return updated;
    });

    // @feature:redis:start
    await roleAccess.clear();
    await cacheService.del(`${CACHE_PREFIX}:${id}`);
    await cacheService.invalidatePattern(`${CACHE_PREFIX}:*`);
    await cacheService.invalidatePattern(`${ROLE_MODULE}:*`);
    // Renaming a permission invalidates all user and permission caches
    await cacheService.invalidatePattern("permissions:*");
    await cacheService.invalidatePattern(`${USER_MODULE}:*`);
    // @feature:redis:end
    return permission;
  }

  async delete(id: string, user: JwtUserPayload, _requestId?: string) {
    await prisma.$transaction(async (tx) => {
      const existingPermission = await repository.findById(id, tx);
      if (!existingPermission) throw HttpError.notFound("Permission not found");
      assertNotSystemName(
        SYSTEM_PERMISSIONS,
        "permission",
        existingPermission.name,
      );
      await assertPermissionsWithinActor(tx, user.id, [id]);
      const deleted = await repository.delete(id, tx);
      if (!deleted) throw HttpError.notFound("Permission not found");

      // @feature:audit:start
      await auditService.persist({
        action: AuditAction.DELETE,
        module: PERMISSION_MODULE,
        entityId: id,
        userId: user.id,
        before: existingPermission,
        requestId: _requestId,
        trx: tx,
      });
      // @feature:audit:end
    });

    // @feature:redis:start
    await roleAccess.clear();
    await cacheService.del(`${CACHE_PREFIX}:${id}`);
    await cacheService.invalidatePattern(`${CACHE_PREFIX}:*`);
    await cacheService.invalidatePattern(`${ROLE_MODULE}:*`);
    await cacheService.invalidatePattern("permissions:*");
    await cacheService.invalidatePattern(`${USER_MODULE}:*`);
    // @feature:redis:end
  }
}
