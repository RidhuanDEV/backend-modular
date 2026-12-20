import { RoleRepository } from "./role.repository.js";
import { prisma } from "../../config/prisma.js";
import { HttpError } from "../../core/errors/http-error.js";
// @feature:redis:start
import { cacheService } from "../../core/cache/cache.service.js";
import { roleAccess } from "../../core/cache/access-cache.js";
import { roleCacheSchema } from "../../core/cache/cache-schemas.js";
import { z } from "zod";
import { USER_MODULE } from "../../constants/modules.constants.js";
// @feature:redis:end
// @feature:audit:start
import { auditService } from "../../core/audit/audit.service.js";
import { AuditAction } from "../../constants/audit.constants.js";
// @feature:audit:end
// @feature:redis || audit:start
import { ROLE_MODULE } from "../../constants/modules.constants.js";
// @feature:redis || audit:end
import {
  SYSTEM_ROLES,
  assertNotSystemName,
  assertPermissionsWithinActor,
  assertRoleWithinActor,
  guardSystemPermissionHolders,
} from "../../core/auth/privilege.js";
import type {
  CreateRoleDto,
  UpdateRoleDto,
  AssignPermissionsDto,
} from "./role.schema.js";
import type { JwtUserPayload } from "../../types/index.js";

const repository = new RoleRepository();
// @feature:redis:start
const CACHE_PREFIX = ROLE_MODULE;
// @feature:redis:end

export class RoleService {
  async findAll() {
    // @feature:redis:start
    const cacheKey = `${CACHE_PREFIX}:list`;
    const cached = await cacheService.get(cacheKey, z.array(roleCacheSchema));
    if (cached) return cached;
    // @feature:redis:end

    const roles = await repository.findAll();
    // @feature:redis:start
    await cacheService.set(cacheKey, roles, 300);
    // @feature:redis:end
    return roles;
  }

  async findById(id: string) {
    // @feature:redis:start
    const cacheKey = `${CACHE_PREFIX}:${id}`;
    const cached = await cacheService.get(cacheKey, roleCacheSchema);
    if (cached) return cached;
    // @feature:redis:end

    const role = await repository.findById(id);
    if (!role) throw HttpError.notFound("Role not found");

    // @feature:redis:start
    await cacheService.set(cacheKey, role, 300);
    // @feature:redis:end
    return role;
  }

  async create(dto: CreateRoleDto, _user: JwtUserPayload, _requestId?: string) {
    assertNotSystemName(SYSTEM_ROLES, "role", dto.name);
    const existing = await repository.findByName(dto.name);
    if (existing) throw HttpError.conflict(`Role '${dto.name}' already exists`);

    const role = await prisma.$transaction(async (tx) => {
      const created = await repository.create(dto, tx);
      // @feature:audit:start
      await auditService.persist({
        action: AuditAction.CREATE,
        module: ROLE_MODULE,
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
    await cacheService.invalidatePattern(`${CACHE_PREFIX}:*`);
    // @feature:redis:end
    return role;
  }

  async update(
    id: string,
    dto: UpdateRoleDto,
    user: JwtUserPayload,
    _requestId?: string,
  ) {
    if (dto.name) {
      const existing = await repository.findByName(dto.name);
      if (existing && existing.id !== id) {
        throw HttpError.conflict(`Role '${dto.name}' already exists`);
      }
    }

    const role = await prisma.$transaction(async (tx) => {
      const existingRole = await repository.findById(id, tx);
      if (!existingRole) throw HttpError.notFound("Role not found");
      // Code depends on system role names (registration, root exemption), so they are fixed.
      if (dto.name !== undefined && dto.name !== existingRole.name) {
        assertNotSystemName(SYSTEM_ROLES, "role", existingRole.name);
        assertNotSystemName(SYSTEM_ROLES, "role", dto.name);
      }
      await assertRoleWithinActor(tx, user.id, id);
      const updated = await repository.update(id, dto, tx);
      if (!updated) throw HttpError.notFound("Role not found");

      // @feature:audit:start
      await auditService.persist({
        action: AuditAction.UPDATE,
        module: ROLE_MODULE,
        entityId: id,
        userId: user.id,
        before: existingRole,
        after: updated,
        requestId: _requestId,
        trx: tx,
      });
      // @feature:audit:end

      return updated;
    });

    // @feature:redis:start
    await cacheService.del(`${CACHE_PREFIX}:${id}`);
    await cacheService.invalidatePattern(`${CACHE_PREFIX}:*`);
    await cacheService.invalidatePattern(`${USER_MODULE}:*`);
    // @feature:redis:end
    return role;
  }

  async delete(id: string, user: JwtUserPayload, _requestId?: string) {
    await prisma.$transaction(async (tx) => {
      const existingRole = await repository.findById(id, tx);
      if (!existingRole) throw HttpError.notFound("Role not found");
      assertNotSystemName(SYSTEM_ROLES, "role", existingRole.name);
      await assertRoleWithinActor(tx, user.id, id);
      const deleted = await repository.delete(id, tx);
      if (!deleted) throw HttpError.notFound("Role not found");

      // @feature:audit:start
      await auditService.persist({
        action: AuditAction.DELETE,
        module: ROLE_MODULE,
        entityId: id,
        userId: user.id,
        before: existingRole,
        requestId: _requestId,
        trx: tx,
      });
      // @feature:audit:end
    });

    // @feature:redis:start
    await roleAccess.clear();
    await cacheService.del(`${CACHE_PREFIX}:${id}`);
    await cacheService.invalidatePattern(`${CACHE_PREFIX}:*`);
    // Invalidate all permission and user caches (users with this role need refresh)
    await cacheService.invalidatePattern("permissions:*");
    await cacheService.invalidatePattern(`${USER_MODULE}:*`);
    // @feature:redis:end
  }

  async assignPermissions(
    id: string,
    dto: AssignPermissionsDto,
    user: JwtUserPayload,
    _requestId?: string,
  ) {
    const updatedRole = await prisma.$transaction(async (tx) => {
      const existingRole = await repository.findById(id, tx);
      if (!existingRole) throw HttpError.notFound("Role not found");
      const known = await tx.permission.count({
        where: { id: { in: [...new Set(dto.permissionIds)] } },
      });
      if (known !== new Set(dto.permissionIds).size)
        throw HttpError.notFound("Permission not found");
      // Both the permissions being removed and the ones being granted must be within the actor's own.
      await assertRoleWithinActor(tx, user.id, id);
      await assertPermissionsWithinActor(tx, user.id, dto.permissionIds);
      const holders = await guardSystemPermissionHolders(tx);
      await repository.setPermissions(id, dto.permissionIds, tx);
      await holders();
      const updated = await repository.findById(id, tx);
      if (!updated) throw HttpError.notFound("Role not found");

      // @feature:audit:start
      await auditService.persist({
        action: AuditAction.ASSIGN_PERMISSIONS,
        module: ROLE_MODULE,
        entityId: id,
        userId: user.id,
        before: existingRole,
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
    // Invalidate permission and user caches for all users with this role
    await cacheService.invalidatePattern("permissions:*");
    await cacheService.invalidatePattern(`${USER_MODULE}:*`);
    // @feature:redis:end

    return updatedRole;
  }
}
