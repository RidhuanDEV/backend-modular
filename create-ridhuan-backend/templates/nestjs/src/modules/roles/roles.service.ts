import { textSearchPage } from "../../platform/database/text-search";
import { Injectable, NotFoundException } from "@nestjs/common";
import type { Prisma } from "../../generated/prisma/client";
import { PrismaService } from "../../platform/database/prisma.service";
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
// @feature:audit || redis:start
import { EndpointPolicyService } from "../../common/endpoint/endpoint.registry";
// @feature:audit || redis:end
import type { Actor } from "../../common/http/request-context";
import { pagination, type PaginationMeta } from "../../common/http/response";
import { sortColumn, type PageQueryDto } from "../../common/dto/pagination.dto";
import type {
  AssignPermissionsDto,
  CreateRoleDto,
  RoleResponseDto,
  UpdateRoleDto,
} from "./dto/role.dto";
import {
  SYSTEM_ROLES,
  assertNotSystemName,
  assertPermissionsWithinActor,
  assertRoleWithinActor,
  guardSystemPermissionHolders,
} from "../../common/auth/privilege";

const include = { permissions: { include: { permission: true } } } as const;
type RoleRecord = Prisma.RoleGetPayload<{ include: typeof include }>;
function mapRole(value: RoleRecord): RoleResponseDto {
  return {
    id: value.id,
    name: value.name,
    permissions: value.permissions.map(({ permission: { id, name } }) => ({
      id,
      name,
      permission: { id, name },
    })),
    createdAt: value.createdAt.toISOString(),
    updatedAt: value.updatedAt.toISOString(),
  };
}
// @feature:redis:start
function isRoleResponse(value: unknown): value is RoleResponseDto {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.name === "string" &&
    Array.isArray(value.permissions) &&
    value.permissions.every(
      (item) =>
        isRecord(item) &&
        typeof item.id === "string" &&
        typeof item.name === "string" &&
        isRecord(item.permission) &&
        item.permission.id === item.id &&
        item.permission.name === item.name,
    ) &&
    typeof value.createdAt === "string" &&
    typeof value.updatedAt === "string"
  );
}
function isRolePage(
  value: unknown,
): value is { data: RoleResponseDto[]; meta: PaginationMeta } {
  return (
    isRecord(value) &&
    Array.isArray(value.data) &&
    value.data.every(isRoleResponse) &&
    isPaginationMeta(value.meta)
  );
}
// @feature:redis:end

@Injectable()
export class RolesService {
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
  ): Promise<{ data: RoleResponseDto[]; meta: PaginationMeta }> {
    // @feature:redis:start
    const version = await this.cache.version("roles");
    const key = `roles:${version}:list:${JSON.stringify(query)}`;
    if (version && this.policy.for("role.list").cache === "read") {
      const cached = await this.cache.get(key, isRolePage);
      if (cached) return cached;
    }
    // @feature:redis:end
    const matches = query.search
      ? await textSearchPage(this.prisma, "roles", query)
      : undefined;
    const where: Prisma.RoleWhereInput = {
      ...(matches ? { id: { in: matches.ids } } : {}),
    };
    const sortBy = sortColumn(query.sortBy, ["name", "createdAt", "updatedAt"]);
    const [items, pageCount] = await this.prisma.$transaction([
      this.prisma.role.findMany({
        where,
        include,
        skip: matches ? 0 : (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: [{ [sortBy]: query.orderBy }, { id: "asc" }],
      }),
      this.prisma.role.count({ where }),
    ]);
    const total = matches?.total ?? pageCount;
    const result = {
      data: items.map(mapRole),
      meta: pagination(query.page, query.limit, total),
    };
    // @feature:redis:start
    if (version && this.policy.for("role.list").cache === "read")
      await this.cache.set(key, result);
    // @feature:redis:end
    return result;
  }
  async get(id: string): Promise<RoleResponseDto> {
    // @feature:redis:start
    const version = await this.cache.version("roles");
    const key = `roles:${version}:get:${id}`;
    if (version && this.policy.for("role.get").cache === "read") {
      const cached = await this.cache.get(key, isRoleResponse);
      if (cached) return cached;
    }
    // @feature:redis:end
    const item = await this.prisma.role.findUnique({ where: { id }, include });
    if (!item) throw new NotFoundException("Role not found");
    const result = mapRole(item);
    // @feature:redis:start
    if (version && this.policy.for("role.get").cache === "read")
      await this.cache.set(key, result);
    // @feature:redis:end
    return result;
  }
  async create(
    dto: CreateRoleDto,
    actor: Actor,
    requestId?: string,
  ): Promise<RoleResponseDto> {
    assertNotSystemName(SYSTEM_ROLES, "role", dto.name);
    const item = await (async () => {
      // @feature:audit:start
      return this.audit.transact(async (tx) => {
        const value = await tx.role.create({
          data: { name: dto.name },
          include,
        });
        return [
          value,
          {
            endpointId: "role.create",
            policy: this.policy.for("role.create"),
            actor,
            behavior: "created",
            module: "roles",
            entityId: value.id,
            after: { id: value.id, name: value.name },
            ...(requestId ? { requestId } : {}),
          },
        ] as const;
      });
      // @feature:audit:else
      void actor;
      void requestId;
      return this.prisma.role.create({
        data: { name: dto.name },
        include,
      });
      // @feature:audit:end
    })();
    // @feature:redis:start
    await this.cache.invalidate("roles");
    // @feature:redis:end
    return mapRole(item);
  }
  async update(
    id: string,
    dto: UpdateRoleDto,
    actor: Actor,
    requestId?: string,
  ): Promise<RoleResponseDto> {
    const run = async (tx: Prisma.TransactionClient) => {
      const prior = await tx.role.findUnique({ where: { id }, include });
      if (!prior) throw new NotFoundException("Role not found");
      // Code depends on system role names (registration, root exemption), so they are fixed.
      if (dto.name !== undefined && dto.name !== prior.name) {
        assertNotSystemName(SYSTEM_ROLES, "role", prior.name);
        assertNotSystemName(SYSTEM_ROLES, "role", dto.name);
      }
      await assertRoleWithinActor(tx, actor.roleId, id);
      const next = await tx.role.update({
        where: { id },
        data: { ...(dto.name !== undefined ? { name: dto.name } : {}) },
        include,
      });
      return { prior, next };
    };
    const value = await (async () => {
      // @feature:audit:start
      return this.audit.transact(async (tx) => {
        const { prior, next } = await run(tx);
        return [
          next,
          {
            endpointId: "role.update",
            policy: this.policy.for("role.update"),
            actor,
            behavior: "updated",
            module: "roles",
            entityId: id,
            before: { id, name: prior.name },
            after: { id, name: next.name },
            ...(requestId ? { requestId } : {}),
          },
        ] as const;
      });
      // @feature:audit:else
      void requestId;
      return (await this.prisma.$transaction(run)).next;
      // @feature:audit:end
    })();
    // @feature:redis:start
    await this.cache.invalidate("roles");
    await this.cache.invalidate("users");
    // @feature:redis:end
    return mapRole(value);
  }
  async delete(id: string, actor: Actor, requestId?: string): Promise<void> {
    const run = async (tx: Prisma.TransactionClient) => {
      const prior = await tx.role.findUnique({ where: { id } });
      if (!prior) throw new NotFoundException("Role not found");
      assertNotSystemName(SYSTEM_ROLES, "role", prior.name);
      await assertRoleWithinActor(tx, actor.roleId, id);
      await tx.role.delete({ where: { id } });
      return prior;
    };
    await (async () => {
      // @feature:audit:start
      return this.audit.transact(async (tx) => {
        const prior = await run(tx);
        return [
          undefined,
          {
            endpointId: "role.delete",
            policy: this.policy.for("role.delete"),
            actor,
            behavior: "deleted",
            module: "roles",
            entityId: id,
            before: { id, name: prior.name },
            ...(requestId ? { requestId } : {}),
          },
        ] as const;
      });
      // @feature:audit:else
      void requestId;
      await this.prisma.$transaction(run);
      // @feature:audit:end
    })();
    // @feature:redis:start
    await this.access.roles.clear();
    await this.cache.invalidate("roles");
    await this.cache.invalidate("users");
    // @feature:redis:end
  }
  async assign(
    id: string,
    dto: AssignPermissionsDto,
    actor: Actor,
    requestId?: string,
  ): Promise<RoleResponseDto> {
    const run = async (tx: Prisma.TransactionClient) => {
      const prior = await tx.role.findUnique({ where: { id }, include });
      if (!prior) throw new NotFoundException("Role not found");
      const count = await tx.permission.count({
        where: { id: { in: dto.permissionIds } },
      });
      if (count !== new Set(dto.permissionIds).size)
        throw new NotFoundException("Permission not found");
      // Both the permissions being removed and the ones being granted must be within the actor's own.
      await assertRoleWithinActor(tx, actor.roleId, id);
      await assertPermissionsWithinActor(tx, actor.roleId, dto.permissionIds);
      const holders = await guardSystemPermissionHolders(tx);
      await tx.rolePermission.deleteMany({ where: { roleId: id } });
      await tx.rolePermission.createMany({
        data: [...new Set(dto.permissionIds)].map((permissionId) => ({
          roleId: id,
          permissionId,
        })),
      });
      await holders();
      const next = await tx.role.findUniqueOrThrow({ where: { id }, include });
      return { prior, next };
    };
    const value = await (async () => {
      // @feature:audit:start
      return this.audit.transact(async (tx) => {
        const { prior, next } = await run(tx);
        return [
          next,
          {
            endpointId: "role.assignPermissions",
            policy: this.policy.for("role.assignPermissions"),
            actor,
            behavior: "permissions_assigned",
            module: "roles",
            entityId: id,
            before: {
              permissionIds: prior.permissions.map((item) => item.permissionId),
            },
            after: { permissionIds: dto.permissionIds },
            ...(requestId ? { requestId } : {}),
          },
        ] as const;
      });
      // @feature:audit:else
      void requestId;
      return (await this.prisma.$transaction(run)).next;
      // @feature:audit:end
    })();
    // @feature:redis:start
    await this.access.roles.clear();
    await this.cache.invalidate("roles");
    await this.cache.invalidate("users");
    // @feature:redis:end
    return mapRole(value);
  }
}
