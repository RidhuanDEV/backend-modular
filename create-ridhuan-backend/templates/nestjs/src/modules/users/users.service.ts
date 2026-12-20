import { textSearchPage } from "../../platform/database/text-search";
import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import bcrypt from "bcrypt";
import type { Prisma } from "../../generated/prisma/client";
// @feature:audit:start
import { AuditService } from "../../common/audit/audit.service";
// @feature:audit:end
// @feature:redis:start
import { AccessCacheService } from "../../common/cache/access-cache.service";
import {
  CacheService,
  isPaginationMeta,
  isRecord,
} from "../../common/cache/cache.service";
// @feature:redis:end
import {
  fieldsAllowed,
  type PageQueryDto,
  sortColumn,
} from "../../common/dto/pagination.dto";
// @feature:audit || redis:start
import { EndpointPolicyService } from "../../common/endpoint/endpoint.registry";
// @feature:audit || redis:end
import type { Actor } from "../../common/http/request-context";
import { pagination, type PaginationMeta } from "../../common/http/response";
import { PrismaService } from "../../platform/database/prisma.service";
import type {
  CreateUserDto,
  UpdateUserDto,
  UserResponseDto,
} from "./dto/user.dto";
// @feature:rbac:start
import {
  guardSystemPermissionHolders,
  assertRoleWithinActor,
  revokeUserSessions,
} from "../../common/auth/privilege";
// @feature:rbac:end

const include = {
  // @feature:rbac:start
  role: { include: { permissions: { include: { permission: true } } } },
  // @feature:rbac:end
} as const;
type UserRecord = Prisma.UserGetPayload<{ include: typeof include }>;
function mapUser(value: UserRecord): UserResponseDto {
  return {
    id: value.id,
    email: value.email,
    // @feature:rbac:start
    roleId: value.roleId,
    role: {
      id: value.role.id,
      name: value.role.name,
      permissions: value.role.permissions.map((grant) => ({
        id: grant.permission.id,
        name: grant.permission.name,
      })),
    },
    // @feature:rbac:end
    createdAt: value.createdAt.toISOString(),
    updatedAt: value.updatedAt.toISOString(),
  };
}
function project(
  value: UserResponseDto,
  fields: readonly string[] | undefined,
): Partial<UserResponseDto> {
  if (!fields) return value;
  const selected: Partial<UserResponseDto> = {};
  for (const field of fields) {
    if (field === "id") selected.id = value.id;
    if (field === "email") selected.email = value.email;
    // @feature:rbac:start
    if (field === "roleId") selected.roleId = value.roleId;
    // @feature:rbac:end
  }
  return selected;
}
// @feature:redis:start
function isUserResponse(value: unknown): value is UserResponseDto {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.email === "string" &&
    // @feature:rbac:start
    typeof value.roleId === "string" &&
    isRecord(value.role) &&
    typeof value.role.id === "string" &&
    typeof value.role.name === "string" &&
    Array.isArray(value.role.permissions) &&
    // @feature:rbac:end
    typeof value.createdAt === "string" &&
    typeof value.updatedAt === "string"
  );
}
function isPartialUserResponse(
  value: unknown,
): value is Partial<UserResponseDto> {
  return (
    isRecord(value) &&
    (value.id === undefined || typeof value.id === "string") &&
    (value.email === undefined || typeof value.email === "string")
  );
}
function isUserPage(
  value: unknown,
): value is { data: Partial<UserResponseDto>[]; meta: PaginationMeta } {
  return (
    isRecord(value) &&
    Array.isArray(value.data) &&
    value.data.every(isPartialUserResponse) &&
    isPaginationMeta(value.meta)
  );
}
// @feature:redis:end
@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    // @feature:audit:start
    private readonly audit: AuditService,
    // @feature:audit:end
    // @feature:audit || redis:start
    private readonly policy: EndpointPolicyService,
    // @feature:audit || redis:end
    // @feature:redis:start
    private readonly cache: CacheService,
    private readonly access: AccessCacheService,
    // @feature:redis:end
  ) {}

  async list(
    query: PageQueryDto,
    actor: Actor,
  ): Promise<{ data: Partial<UserResponseDto>[]; meta: PaginationMeta }> {
    const fields = fieldsAllowed(query.fields, [
      "id",
      "email",
      // @feature:rbac:start
      "roleId",
      // @feature:rbac:end
    ]);
    // @feature:redis:start
    const version = await this.cache.version("users");
    const key = `users:${version}:list:${actor.id}:${JSON.stringify(query)}`;
    if (version && this.policy.for("user.list").cache === "read") {
      const cached = await this.cache.get(key, isUserPage);
      if (cached) return cached;
    }
    // @feature:redis:end
    const matches = query.search
      ? await textSearchPage(this.prisma, "users", query)
      : undefined;
    const where: Prisma.UserWhereInput = {
      deletedAt: null,
      ...(matches ? { id: { in: matches.ids } } : {}),
    };
    const sortBy = sortColumn(query.sortBy, [
      "createdAt",
      "updatedAt",
      "email",
    ]);
    const [items, pageCount] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        include,
        skip: matches ? 0 : (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: [{ [sortBy]: query.orderBy }, { id: "asc" }],
      }),
      this.prisma.user.count({ where }),
    ]);
    const total = matches?.total ?? pageCount;
    const result = {
      data: items.map((item) => project(mapUser(item), fields)),
      meta: pagination(query.page, query.limit, total),
    };
    // @feature:redis:start
    if (version && this.policy.for("user.list").cache === "read")
      await this.cache.set(key, result);
    // @feature:redis:end
    return result;
  }
  async get(id: string, actor: Actor): Promise<UserResponseDto> {
    // @feature:redis:start
    const version = await this.cache.version("users");
    const key = `users:${version}:get:${actor.id}:${id}`;
    if (version && this.policy.for("user.get").cache === "read") {
      const cached = await this.cache.get(key, isUserResponse);
      if (cached) return cached;
    }
    // @feature:redis:end
    const value = await this.prisma.user.findFirst({
      where: { id, deletedAt: null },
      include,
    });
    if (!value) throw new NotFoundException("User not found");
    const result = mapUser(value);
    // @feature:redis:start
    if (version && this.policy.for("user.get").cache === "read")
      await this.cache.set(key, result, 120);
    // @feature:redis:end
    return result;
  }
  async create(
    dto: CreateUserDto,
    actor: Actor,
    requestId?: string,
  ): Promise<UserResponseDto> {
    const password = await bcrypt.hash(dto.password, 12);
    const execute = async (tx: Prisma.TransactionClient) => {
      // @feature:rbac:start
      await assertRoleWithinActor(tx, actor.roleId, dto.roleId);
      // @feature:rbac:end
      return tx.user.create({
        data: {
          email: dto.email.trim().toLowerCase(),
          password,
          // @feature:rbac:start
          roleId: dto.roleId,
          // @feature:rbac:end
        },
        include,
      });
    };
    const value = await (async () => {
      // @feature:audit:start
      return this.audit.transact(async (tx) => {
        const next = await execute(tx);
        return [
          next,
          {
            endpointId: "user.create",
            policy: this.policy.for("user.create"),
            actor,
            behavior: "created",
            module: "user",
            entityId: next.id,
            after: {
              id: next.id,
              email: next.email,
              // @feature:rbac:start
              roleId: next.roleId,
              // @feature:rbac:end
            },
            ...(requestId ? { requestId } : {}),
          },
        ] as const;
      });
      // @feature:audit:else
      return this.prisma.$transaction(execute);
      // @feature:audit:end
    })();
    // @feature:redis:start
    await this.cache.invalidate("users");
    // @feature:redis:end
    return mapUser(value);
  }
  async update(
    id: string,
    dto: UpdateUserDto,
    actor: Actor,
    requestId?: string,
  ): Promise<UserResponseDto> {
    const execute = async (tx: Prisma.TransactionClient) => {
      const prior = await tx.user.findFirst({
        where: { id, deletedAt: null },
        include,
      });
      if (!prior) throw new NotFoundException("User not found");
      // @feature:rbac:start
      await assertRoleWithinActor(tx, actor.roleId, prior.roleId);
      if (dto.roleId !== undefined)
        await assertRoleWithinActor(tx, actor.roleId, dto.roleId);
      const roleChanged =
        dto.roleId !== undefined && dto.roleId !== prior.roleId;
      const holders = roleChanged
        ? await guardSystemPermissionHolders(tx)
        : undefined;
      // @feature:rbac:end
      const next = await tx.user.update({
        where: { id },
        data: {
          ...(dto.email !== undefined
            ? { email: dto.email.trim().toLowerCase() }
            : {}),
          // @feature:rbac:start
          ...(dto.roleId !== undefined ? { roleId: dto.roleId } : {}),
          // @feature:rbac:end
        },
        include,
      });
      // @feature:rbac:start
      await holders?.();
      if (roleChanged) await revokeUserSessions(tx, id);
      // @feature:rbac:end
      return { prior, next };
    };
    const value = await (async () => {
      // @feature:audit:start
      return this.audit.transact(async (tx) => {
        const { prior, next } = await execute(tx);
        return [
          next,
          {
            endpointId: "user.update",
            policy: this.policy.for("user.update"),
            actor,
            behavior: "updated",
            module: "user",
            entityId: id,
            before: {
              id,
              email: prior.email,
              // @feature:rbac:start
              roleId: prior.roleId,
              // @feature:rbac:end
            },
            after: {
              id,
              email: next.email,
              // @feature:rbac:start
              roleId: next.roleId,
              // @feature:rbac:end
            },
            ...(requestId ? { requestId } : {}),
          },
        ] as const;
      });
      // @feature:audit:else
      const { next } = await this.prisma.$transaction(execute);
      return next;
      // @feature:audit:end
    })();
    // @feature:redis:start
    await this.access.users.clear(id);
    await this.cache.invalidate("users");
    // @feature:redis:end
    return mapUser(value);
  }
  async delete(id: string, actor: Actor, requestId?: string): Promise<void> {
    if (id === actor.id)
      throw new ForbiddenException("You cannot delete your own account");
    const execute = async (tx: Prisma.TransactionClient) => {
      const prior = await tx.user.findFirst({
        where: { id, deletedAt: null },
        include,
      });
      if (!prior) throw new NotFoundException("User not found");
      // @feature:rbac:start
      await assertRoleWithinActor(tx, actor.roleId, prior.roleId);
      const holders = await guardSystemPermissionHolders(tx);
      // @feature:rbac:end
      await tx.user.update({ where: { id }, data: { deletedAt: new Date() } });
      // @feature:rbac:start
      await holders();
      // @feature:rbac:end
      await (async () => {
        // @feature:rbac:start
        return revokeUserSessions(tx, id);
        // @feature:rbac:else
        const now = new Date();
        await tx.refreshFamily.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: now },
        });
        await tx.refreshToken.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: now },
        });
        // @feature:rbac:end
      })();
      return prior;
    };
    await (async () => {
      // @feature:audit:start
      return this.audit.transact(async (tx) => {
        const prior = await execute(tx);
        return [
          undefined,
          {
            endpointId: "user.delete",
            policy: this.policy.for("user.delete"),
            actor,
            behavior: "deleted",
            module: "user",
            entityId: id,
            before: {
              id,
              email: prior.email,
              // @feature:rbac:start
              roleId: prior.roleId,
              // @feature:rbac:end
            },
            ...(requestId ? { requestId } : {}),
          },
        ] as const;
      });
      // @feature:audit:else
      await this.prisma.$transaction(execute);
      // @feature:audit:end
    })();
    // @feature:redis:start
    await this.access.users.clear(id);
    await this.cache.invalidate("users");
    // @feature:redis:end
  }
}
