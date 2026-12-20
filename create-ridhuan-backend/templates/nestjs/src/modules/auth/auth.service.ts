import { randomBytes, randomUUID, createHash } from "node:crypto";
import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import bcrypt from "bcrypt";
import type { Prisma } from "../../generated/prisma/client";
import type { AppConfig } from "../../config/env.validation";
import { PrismaService } from "../../platform/database/prisma.service";
// @feature:audit:start
import { AuditService } from "../../common/audit/audit.service";
import { EndpointPolicyService } from "../../common/endpoint/endpoint.registry";
// @feature:audit:end
import type { Actor } from "../../common/http/request-context";
import type {
  IssuedTokens,
  AuthUserResponseDto,
  CurrentUserResponseDto,
  LoginDto,
  RegisterDto,
} from "./dto/auth.dto";

import { lockRefreshFamily } from "../../common/auth/refresh-family";

const DAY_MS = 86400000;
function hashToken(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}
// Unknown emails still pay one bcrypt comparison so response time does not reveal which accounts exist.
let timingHash: Promise<string> | undefined;
function dummyPasswordHash(): Promise<string> {
  timingHash ??= bcrypt.hash(randomBytes(16).toString("hex"), 12);
  return timingHash;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    // @feature:audit:start
    private readonly audit: AuditService,
    private readonly policy: EndpointPolicyService,
    // @feature:audit:end
    private readonly jwt: JwtService,
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  private toUser(user: {
    id: string;
    email: string;
    // @feature:rbac:start
    roleId: string;
    // @feature:rbac:end
    createdAt: Date;
    updatedAt: Date;
  }): AuthUserResponseDto {
    return {
      id: user.id,
      email: user.email,
      // @feature:rbac:start
      roleId: user.roleId,
      // @feature:rbac:end
      createdAt: user.createdAt.toISOString(),
      updatedAt: user.updatedAt.toISOString(),
    };
  }

  // A token lives for the idle window but never past its family's absolute expiry.
  private idleExpiry(now: Date, familyExpiresAt: Date): Date {
    const idle = this.config.get("REFRESH_TOKEN_IDLE_DAYS", { infer: true });
    return new Date(
      Math.min(now.getTime() + idle * DAY_MS, familyExpiresAt.getTime()),
    );
  }

  private async issue(
    user: { id: string },
    familyId: string,
    familyExpiresAt: Date,
    writer: Pick<
      Prisma.TransactionClient,
      "refreshToken" | "refreshFamily"
    > = this.prisma,
  ): Promise<IssuedTokens> {
    const token = await this.jwt.signAsync(
      { sub: user.id, tokenUse: "access" },
      {
        secret: this.config.get("JWT_SECRET", { infer: true }),
        algorithm: "HS256",
        expiresIn: "15m",
        issuer: this.config.get("JWT_ISSUER", { infer: true }),
        audience: this.config.get("JWT_AUDIENCE", { infer: true }),
      },
    );
    const refreshToken = randomBytes(48).toString("base64url");
    await writer.refreshFamily.create({
      data: { id: familyId, userId: user.id, expiresAt: familyExpiresAt },
    });
    await writer.refreshToken.create({
      data: {
        tokenHash: hashToken(refreshToken),
        familyId,
        userId: user.id,
        expiresAt: this.idleExpiry(new Date(), familyExpiresAt),
      },
    });
    return { token, refreshToken };
  }

  async register(
    input: RegisterDto,
    requestId?: string,
  ): Promise<AuthUserResponseDto> {
    const email = normalizeEmail(input.email);
    const existing = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });
    if (existing) throw new ConflictException("Email already registered");
    // @feature:rbac:start
    const role = await this.prisma.role.findUnique({ where: { name: "user" } });
    if (!role) throw new Error("Default user role has not been seeded");
    // @feature:rbac:end
    const password = await bcrypt.hash(input.password, 12);
    const create = (tx: Prisma.TransactionClient) =>
      tx.user.create({
        data: {
          email,
          password,
          // @feature:rbac:start
          roleId: role.id,
          // @feature:rbac:end
        },
        // @feature:rbac:start
        include: { role: true },
        // @feature:rbac:end
      });
    // @feature:audit:start
    return this.toUser(
      await this.audit.transact(async (tx) => {
        const created = await create(tx);
        return [
          created,
          {
            endpointId: "auth.register",
            policy: this.policy.for("auth.register"),
            behavior: "created",
            module: "auth",
            entityId: created.id,
            after: {
              id: created.id,
              email: created.email,
              // @feature:rbac:start
              role: created.role.name,
              // @feature:rbac:end
            },
            ...(requestId ? { requestId } : {}),
          },
        ] as const;
      }),
    );
    // @feature:audit:else
    return this.toUser(await this.prisma.$transaction(create));
    // @feature:audit:end
  }

  async login(input: LoginDto, requestId?: string): Promise<IssuedTokens> {
    const user = await this.prisma.user.findUnique({
      where: { email: normalizeEmail(input.email) },
      // @feature:rbac:start
      include: { role: true },
      // @feature:rbac:end
    });
    const matches = await bcrypt.compare(
      input.password,
      user?.password ?? (await dummyPasswordHash()),
    );
    if (!user || user.deletedAt || !matches)
      throw new UnauthorizedException("Invalid credentials");
    // @feature:audit:start
    const policy = this.policy.for("auth.login");
    const change = {
      endpointId: "auth.login" as const,
      policy,
      behavior: "login",
      module: "auth",
      entityId: user.id,
      actor: {
        id: user.id,
        email: user.email,
        // @feature:rbac:start
        roleId: user.roleId,
        // @feature:rbac:end
      },
      ...(requestId ? { requestId } : {}),
    };
    // @feature:audit:end
    const result = await this.prisma.$transaction(async (tx) => {
      // Active families retain their consumed hashes for replay detection.
      const tokens = await this.issue(
        user,
        randomUUID(),
        new Date(
          Date.now() +
            this.config.get("REFRESH_TOKEN_ABSOLUTE_DAYS", { infer: true }) *
              DAY_MS,
        ),
        tx,
      );
      // @feature:audit:start
      if (policy.audit === "required") await this.audit.write(change, tx);
      // @feature:audit:end
      return tokens;
    });
    // @feature:audit:start
    if (policy.audit === "optional") await this.audit.write(change);
    // @feature:audit:end
    return result;
  }

  async refresh(value: string, requestId?: string): Promise<IssuedTokens> {
    const existing = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(value) },
    });
    if (!existing) throw new UnauthorizedException("Invalid refresh token");
    const raw = randomBytes(48).toString("base64url");
    // @feature:audit:start
    const actor = await this.prisma.user.findUnique({
      where: { id: existing.userId },
      select: {
        id: true,
        email: true,
        // @feature:rbac:start
        roleId: true,
        // @feature:rbac:end
      },
    });
    const change = {
      endpointId: "auth.refresh" as const,
      policy: this.policy.for("auth.refresh"),
      behavior: "refresh",
      module: "auth",
      entityId: existing.familyId,
      ...(actor ? { actor } : {}),
      ...(requestId ? { requestId } : {}),
    };
    let mutated = false;
    let state:
      | {
          before: { expiresAt: string; revoked: boolean };
          after: { expiresAt: string; revoked: boolean };
        }
      | undefined;
    // @feature:audit:end
    const user = await this.prisma.$transaction(async (tx) => {
      const family = await lockRefreshFamily(tx, existing.familyId);
      const stored = await tx.refreshToken.findUnique({
        where: { id: existing.id },
        include: { user: true },
      });
      if (!family || !stored) return undefined;
      const now = new Date();
      // @feature:audit:start
      const before = {
        expiresAt: family.expiresAt.toISOString(),
        revoked: Boolean(family.revokedAt),
      };
      // @feature:audit:end
      if (
        family.revokedAt ||
        family.expiresAt <= now ||
        stored.revokedAt ||
        stored.expiresAt <= now ||
        stored.user.deletedAt
      ) {
        await tx.refreshFamily.update({
          where: { id: family.id },
          data: { revokedAt: family.revokedAt ?? now },
        });
        await tx.refreshToken.updateMany({
          where: { familyId: family.id, revokedAt: null },
          data: { revokedAt: now },
        });
        // @feature:audit:start
        mutated = true;
        state = {
          before,
          after: { expiresAt: before.expiresAt, revoked: true },
        };
        if (change.policy.audit === "required")
          await this.audit.write(
            { ...change, ...state, behavior: "refresh_replay" },
            tx,
          );
        // @feature:audit:end
        return undefined;
      }
      // Rotation never extends the family: its expiry is the absolute lifetime.
      await tx.refreshToken.update({
        where: { id: stored.id },
        data: { revokedAt: now },
      });
      await tx.refreshToken.create({
        data: {
          tokenHash: hashToken(raw),
          familyId: family.id,
          userId: family.userId,
          expiresAt: this.idleExpiry(now, family.expiresAt),
        },
      });
      // @feature:audit:start
      mutated = true;
      state = {
        before,
        after: { expiresAt: before.expiresAt, revoked: false },
      };
      if (change.policy.audit === "required")
        await this.audit.write({ ...change, ...state }, tx);
      // @feature:audit:end
      return stored.user;
    });
    // @feature:audit:start
    if (mutated && change.policy.audit === "optional")
      await this.audit.write({
        ...change,
        ...state,
        ...(!user ? { behavior: "refresh_replay" } : {}),
      });
    // @feature:audit:end
    if (!user)
      throw new UnauthorizedException("Invalid or expired refresh token");
    const token = await this.jwt.signAsync(
      { sub: user.id, tokenUse: "access" },
      {
        secret: this.config.get("JWT_SECRET", { infer: true }),
        algorithm: "HS256",
        expiresIn: "15m",
        issuer: this.config.get("JWT_ISSUER", { infer: true }),
        audience: this.config.get("JWT_AUDIENCE", { infer: true }),
      },
    );
    return { token, refreshToken: raw };
  }

  async me(actor: Actor): Promise<CurrentUserResponseDto> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: actor.id },
      // @feature:rbac:start
      include: {
        role: { include: { permissions: { include: { permission: true } } } },
      },
      // @feature:rbac:end
    });
    return {
      ...this.toUser(user),
      // @feature:rbac:start
      permissions: user.role.permissions
        .map((grant) => grant.permission.name)
        .sort(),
      // @feature:rbac:end
    };
  }

  async logout(value: string, requestId?: string): Promise<void> {
    const existing = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(value) },
    });
    if (!existing) return;
    // @feature:audit:start
    const actor = await this.prisma.user.findUnique({
      where: { id: existing.userId },
      select: {
        id: true,
        email: true,
        // @feature:rbac:start
        roleId: true,
        // @feature:rbac:end
      },
    });
    const change = {
      endpointId: "auth.logout" as const,
      policy: this.policy.for("auth.logout"),
      behavior: "logout",
      module: "auth",
      entityId: existing.familyId,
      ...(actor ? { actor } : {}),
      ...(requestId ? { requestId } : {}),
    };
    let state:
      | {
          before: { expiresAt: string; revoked: boolean };
          after: { expiresAt: string; revoked: boolean };
        }
      | undefined;
    // @feature:audit:end
    const changed = await this.prisma.$transaction(async (tx) => {
      const family = await lockRefreshFamily(tx, existing.familyId);
      if (!family || family.revokedAt) return false;
      const revokedAt = new Date();
      // @feature:audit:start
      state = {
        before: { expiresAt: family.expiresAt.toISOString(), revoked: false },
        after: { expiresAt: family.expiresAt.toISOString(), revoked: true },
      };
      // @feature:audit:end
      await tx.refreshFamily.update({
        where: { id: family.id },
        data: { revokedAt },
      });
      await tx.refreshToken.updateMany({
        where: { familyId: family.id, revokedAt: null },
        data: { revokedAt },
      });
      // @feature:audit:start
      if (change.policy.audit === "required")
        await this.audit.write({ ...change, ...state }, tx);
      // @feature:audit:end
      return true;
    });
    // @feature:audit:start
    if (changed && change.policy.audit === "optional")
      await this.audit.write({ ...change, ...state });
    // @feature:audit:end
  }
}
