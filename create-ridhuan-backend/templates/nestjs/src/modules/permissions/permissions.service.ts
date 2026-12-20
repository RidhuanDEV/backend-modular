import { textSearchPage } from "../../platform/database/text-search";
import { Injectable, NotFoundException } from "@nestjs/common";
import type { Prisma, Permission } from "../../generated/prisma/client";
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
import { sortColumn, type PageQueryDto } from "../../common/dto/pagination.dto";
// @feature:audit || redis:start
import { EndpointPolicyService } from "../../common/endpoint/endpoint.registry";
// @feature:audit || redis:end
import type { Actor } from "../../common/http/request-context";
import { pagination, type PaginationMeta } from "../../common/http/response";
import { PrismaService } from "../../platform/database/prisma.service";
import type {
  CreatePermissionDto,
  PermissionResponseDto,
  UpdatePermissionDto,
} from "./dto/permission.dto";
import {
  SYSTEM_PERMISSIONS,
  assertNotSystemName,
  assertPermissionsWithinActor,
  grantToPermissionManagers,
} from "../../common/auth/privilege";

function mapPermission(value: Permission): PermissionResponseDto {
  return {
    id: value.id,
    name: value.name,
    createdAt: value.createdAt.toISOString(),
    updatedAt: value.updatedAt.toISOString(),
  };
}
// @feature:redis:start
function isPermissionResponse(value: unknown): value is PermissionResponseDto {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.name === "string" &&
    typeof value.createdAt === "string" &&
    typeof value.updatedAt === "string"
  );
}
function isPermissionPage(
  value: unknown,
): value is { data: PermissionResponseDto[]; meta: PaginationMeta } {
  return (
    isRecord(value) &&
    Array.isArray(value.data) &&
    value.data.every(isPermissionResponse) &&
    isPaginationMeta(value.meta)
  );
}
// @feature:redis:end
@Injectable()
export class PermissionsService {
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
  ): Promise<{ data: PermissionResponseDto[]; meta: PaginationMeta }> {
    // @feature:redis:start
    const version = await this.cache.version("permissions");
    const key = `permissions:${version}:list:${JSON.stringify(query)}`;
    if (version && this.policy.for("permission.list").cache === "read") {
      const cached = await this.cache.get(key, isPermissionPage);
      if (cached) return cached;
    }
    // @feature:redis:end
    const matches = query.search
      ? await textSearchPage(this.prisma, "permissions", query)
      : undefined;
    const where: Prisma.PermissionWhereInput = {
      ...(matches ? { id: { in: matches.ids } } : {}),
    };
    const sortBy = sortColumn(query.sortBy, ["name", "createdAt", "updatedAt"]);
    const [items, pageCount] = await this.prisma.$transaction([
      this.prisma.permission.findMany({
        where,
        skip: matches ? 0 : (query.page - 1) * query.limit,
        take: query.limit,
        orderBy: [{ [sortBy]: query.orderBy }, { id: "asc" }],
      }),
      this.prisma.permission.count({ where }),
    ]);
    const total = matches?.total ?? pageCount;
    const result = {
      data: items.map(mapPermission),
      meta: pagination(query.page, query.limit, total),
    };
    // @feature:redis:start
    if (version && this.policy.for("permission.list").cache === "read")
      await this.cache.set(key, result);
    // @feature:redis:end
    return result;
  }
  async get(id: string): Promise<PermissionResponseDto> {
    // @feature:redis:start
    const version = await this.cache.version("permissions");
    const key = `permissions:${version}:get:${id}`;
    if (version && this.policy.for("permission.get").cache === "read") {
      const cached = await this.cache.get(key, isPermissionResponse);
      if (cached) return cached;
    }
    // @feature:redis:end
    const value = await this.prisma.permission.findUnique({ where: { id } });
    if (!value) throw new NotFoundException("Permission not found");
    const result = mapPermission(value);
    // @feature:redis:start
    if (version && this.policy.for("permission.get").cache === "read")
      await this.cache.set(key, result);
    // @feature:redis:end
    return result;
  }
  async create(
    dto: CreatePermissionDto,
    actor: Actor,
    requestId?: string,
  ): Promise<PermissionResponseDto> {
    assertNotSystemName(SYSTEM_PERMISSIONS, "permission", dto.name);
    const run = async (tx: Prisma.TransactionClient) => {
      const next = await tx.permission.create({ data: { name: dto.name } });
      await grantToPermissionManagers(tx, next.id);
      return next;
    };
    const value = await (async () => {
      // @feature:audit:start
      return this.audit.transact(async (tx) => {
        const next = await run(tx);
        return [
          next,
          {
            endpointId: "permission.create",
            policy: this.policy.for("permission.create"),
            actor,
            behavior: "created",
            module: "permissions",
            entityId: next.id,
            after: { id: next.id, name: next.name },
            ...(requestId ? { requestId } : {}),
          },
        ] as const;
      });
      // @feature:audit:else
      void actor;
      void requestId;
      return this.prisma.$transaction(run);
      // @feature:audit:end
    })();
    // @feature:redis:start
    await this.access.roles.clear();
    await this.cache.invalidate("permissions");
    // @feature:redis:end
    return mapPermission(value);
  }
  async update(
    id: string,
    dto: UpdatePermissionDto,
    actor: Actor,
    requestId?: string,
  ): Promise<PermissionResponseDto> {
    const run = async (tx: Prisma.TransactionClient) => {
      const prior = await tx.permission.findUnique({ where: { id } });
      if (!prior) throw new NotFoundException("Permission not found");
      assertNotSystemName(SYSTEM_PERMISSIONS, "permission", prior.name);
      assertNotSystemName(SYSTEM_PERMISSIONS, "permission", dto.name);
      await assertPermissionsWithinActor(tx, actor.roleId, [id]);
      const next = await tx.permission.update({
        where: { id },
        data: { ...(dto.name !== undefined ? { name: dto.name } : {}) },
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
            endpointId: "permission.update",
            policy: this.policy.for("permission.update"),
            actor,
            behavior: "updated",
            module: "permissions",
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
    await this.access.roles.clear();
    await this.cache.invalidate("permissions");
    await this.cache.invalidate("roles");
    await this.cache.invalidate("users");
    // @feature:redis:end
    return mapPermission(value);
  }
  async delete(id: string, actor: Actor, requestId?: string): Promise<void> {
    const run = async (tx: Prisma.TransactionClient) => {
      const prior = await tx.permission.findUnique({ where: { id } });
      if (!prior) throw new NotFoundException("Permission not found");
      assertNotSystemName(SYSTEM_PERMISSIONS, "permission", prior.name);
      await assertPermissionsWithinActor(tx, actor.roleId, [id]);
      await tx.permission.delete({ where: { id } });
      return prior;
    };
    await (async () => {
      // @feature:audit:start
      return this.audit.transact(async (tx) => {
        const prior = await run(tx);
        return [
          undefined,
          {
            endpointId: "permission.delete",
            policy: this.policy.for("permission.delete"),
            actor,
            behavior: "deleted",
            module: "permissions",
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
    await this.cache.invalidate("permissions");
    await this.cache.invalidate("roles");
    await this.cache.invalidate("users");
    // @feature:redis:end
  }
}
