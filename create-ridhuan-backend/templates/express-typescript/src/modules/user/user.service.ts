import { UserRepository } from "./user.repository.js";
import { prisma } from "../../config/prisma.js";
// @feature:redis:start
import { cacheService } from "../../core/cache/cache.service.js";
import { userAccess } from "../../core/cache/access-cache.js";
import {
  userCacheSchema,
  userListCacheSchema,
} from "../../core/cache/cache-schemas.js";
// @feature:redis:end
// @feature:audit:start
import { auditService } from "../../core/audit/audit.service.js";
import { AuditAction } from "../../constants/audit.constants.js";
// @feature:audit:end
// @feature:redis || audit:start
import { USER_MODULE } from "../../constants/modules.constants.js";
// @feature:redis || audit:end
import { HttpError } from "../../core/errors/http-error.js";
import { buildFindOptions } from "../../core/database/query-builder.js";
import { buildPaginationMeta } from "../../utils/pagination.js";
import { toUserResponse, toUserResponseList } from "./mappers/user.mapper.js";
import { userPolicy } from "./policies/user.policy.js";
import { revokeUserSessions } from "../../core/auth/refresh-family.js";
// @feature:rbac:start
import { guardSystemPermissionHolders } from "../../core/auth/privilege.js";
// @feature:rbac:end
import { userQueryConfig, userSelectableFields } from "./queries/user.query.js";
import { projectFields, selectedFields } from "../../core/http/fields.js";
import bcrypt from "bcrypt";
import type { CreateUserDto } from "./dto/create-user.dto.js";
import type { UpdateUserDto } from "./dto/update-user.dto.js";
import type { SearchUserDto } from "./dto/search-user.dto.js";
import type { JwtUserPayload, PaginationMeta } from "../../types/index.js";
import type {
  UserResponseDto,
  UserResponseProjection,
} from "./dto/user-response.dto.js";

const repository = new UserRepository();
// @feature:redis:start
const CACHE_PREFIX = USER_MODULE;
// @feature:redis:end

export class UserService {
  async findAll(
    query: SearchUserDto,
  ): Promise<{ data: UserResponseProjection[]; meta: PaginationMeta }> {
    // The cache holds full rows; ?fields= only projects them, so it is not part of the key.
    const { fields, ...listQuery } = query;
    const keys = selectedFields(fields, userSelectableFields);
    const project = (result: {
      data: UserResponseProjection[];
      meta: PaginationMeta;
    }) => ({
      data: result.data.map((row) => projectFields(row, keys)),
      meta: result.meta,
    });
    // @feature:redis:start
    const cacheKey = `${CACHE_PREFIX}:list:${JSON.stringify(listQuery)}`;
    const cached = await cacheService.get(cacheKey, userListCacheSchema);
    if (cached) return project(cached);
    // @feature:redis:end
    void listQuery;

    const findOptions = buildFindOptions(query, userQueryConfig);
    const { rows, count } = await repository.findAll(findOptions);
    const { page, limit } = query;

    const result = {
      data: toUserResponseList(rows),
      meta: buildPaginationMeta(page, limit, count),
    };

    // @feature:redis:start
    await cacheService.set(cacheKey, result, 60);
    // @feature:redis:end
    return project(result);
  }

  async findById(id: string): Promise<UserResponseDto> {
    // @feature:redis:start
    const cacheKey = `${CACHE_PREFIX}:${id}`;
    const cached = await cacheService.get(cacheKey, userCacheSchema);
    if (cached) return cached;
    // @feature:redis:end

    const record = await repository.findById(id);
    if (!record) throw HttpError.notFound("User not found");

    const response = toUserResponse(record);
    // @feature:redis:start
    await cacheService.set(cacheKey, response, 120);
    // @feature:redis:end
    return response;
  }

  async create(
    data: CreateUserDto,
    user: JwtUserPayload,
    _requestId?: string,
  ): Promise<UserResponseDto> {
    const password = await bcrypt.hash(data.password, 12);
    const created = await prisma.$transaction(async (tx) => {
      await userPolicy.canCreate(
        user,
        // @feature:rbac:start
        data.roleId,
        tx,
        // @feature:rbac:end
      );
      const record = await repository.create({ ...data, password }, tx);
      // @feature:audit:start
      await auditService.persist({
        action: AuditAction.CREATE,
        module: USER_MODULE,
        entityId: record.id,
        userId: user.id,
        after: record,
        requestId: _requestId,
        trx: tx,
      });
      // @feature:audit:end
      return record;
    });

    // @feature:redis:start
    await cacheService.invalidatePattern(`${CACHE_PREFIX}:list:*`);
    // @feature:redis:end

    const full = await repository.findById(created.id);
    if (!full) throw HttpError.internal("Failed to load created user");
    return toUserResponse(full);
  }

  async update(
    id: string,
    data: UpdateUserDto,
    user: JwtUserPayload,
    _requestId?: string,
  ): Promise<UserResponseDto> {
    const updated = await prisma.$transaction(async (tx) => {
      const existing = await repository.findById(id, tx);
      if (!existing) throw HttpError.notFound("User not found");
      await userPolicy.canUpdate(
        user,
        existing,
        // @feature:rbac:start
        data.roleId,
        tx,
        // @feature:rbac:end
      );
      // @feature:rbac:start
      const roleChanged =
        data.roleId !== undefined && data.roleId !== existing.roleId;
      const holders = roleChanged
        ? await guardSystemPermissionHolders(tx)
        : undefined;
      // @feature:rbac:end
      const record = await repository.update(id, data, tx);
      if (!record) throw HttpError.notFound("User not found");
      // @feature:rbac:start
      await holders?.();
      if (roleChanged) await revokeUserSessions(tx, id);
      // @feature:rbac:end
      // @feature:audit:start
      await auditService.persist({
        action: AuditAction.UPDATE,
        module: USER_MODULE,
        entityId: id,
        userId: user.id,
        before: existing,
        after: record,
        requestId: _requestId,
        trx: tx,
      });
      // @feature:audit:end
      return record;
    });

    // @feature:redis:start
    await userAccess.clear(id);
    await cacheService.del(`${CACHE_PREFIX}:${id}`);
    await cacheService.invalidatePattern(`${CACHE_PREFIX}:list:*`);
    // @feature:redis:end

    const full = await repository.findById(updated.id);
    if (!full) throw HttpError.internal("Failed to load updated user");
    return toUserResponse(full);
  }

  async delete(
    id: string,
    user: JwtUserPayload,
    _requestId?: string,
  ): Promise<void> {
    await prisma.$transaction(async (tx) => {
      const existing = await repository.findById(id, tx);
      if (!existing) throw HttpError.notFound("User not found");
      await userPolicy.canDelete(
        user,
        existing,
        // @feature:rbac:start
        tx,
        // @feature:rbac:end
      );
      // @feature:rbac:start
      const holders = await guardSystemPermissionHolders(tx);
      // @feature:rbac:end
      await repository.delete(id, tx);
      // @feature:rbac:start
      await holders();
      // @feature:rbac:end
      await revokeUserSessions(tx, id);
      // @feature:audit:start
      await auditService.persist({
        action: AuditAction.DELETE,
        module: USER_MODULE,
        entityId: id,
        userId: user.id,
        before: existing,
        requestId: _requestId,
        trx: tx,
      });
      // @feature:audit:end
    });

    // @feature:redis:start
    await userAccess.clear(id);
    await cacheService.del(`${CACHE_PREFIX}:${id}`);
    await cacheService.invalidatePattern(`${CACHE_PREFIX}:list:*`);
    // @feature:redis:end
  }
}
