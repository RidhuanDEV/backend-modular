import bcrypt from "bcrypt";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { AuthRepository } from "./auth.repository.js";
import { signToken } from "../../core/auth/jwt.service.js";
import { HttpError } from "../../core/errors/http-error.js";
// @feature:audit:start
import { auditService } from "../../core/audit/audit.service.js";
import { AuditAction } from "../../constants/audit.constants.js";
import { AUTH_MODULE, USER_MODULE } from "../../constants/modules.constants.js";
// @feature:audit:end
import { prisma } from "../../config/prisma.js";
import { env } from "../../config/env.js";
import type { RegisterDto, LoginDto } from "./auth.schema.js";
import type { Prisma, User } from "@prisma/client";
import type {
  AuthUserResponseDto,
  CurrentUserResponseDto,
} from "./dto/auth-user-response.dto.js";

import { lockRefreshFamily } from "../../core/auth/refresh-family.js";

const SALT_ROUNDS = 12;
// @feature:rbac:start
const DEFAULT_ROLE = "user";
// @feature:rbac:end
const DAY_MS = 24 * 60 * 60 * 1000;
const repository = new AuthRepository();

const transactionRunner = {
  run: <T>(
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> => prisma.$transaction(operation),
};
// @feature:audit:start
transactionRunner.run = (operation) => auditService.transaction(operation);
// @feature:audit:end

function toAuthUserResponse(user: User): AuthUserResponseDto {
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

function hashRefreshToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

// A token lives for the idle window but never past its family's absolute expiry.
function idleExpiry(now: Date, familyExpiresAt: Date): Date {
  return new Date(
    Math.min(
      now.getTime() + env.REFRESH_TOKEN_IDLE_DAYS * DAY_MS,
      familyExpiresAt.getTime(),
    ),
  );
}

function createRefreshToken(): string {
  return randomBytes(32).toString("base64url");
}

// Unknown emails still pay one bcrypt comparison so response time does not reveal which accounts exist.
let timingHash: Promise<string> | undefined;
function dummyPasswordHash(): Promise<string> {
  timingHash ??= bcrypt.hash(randomBytes(16).toString("hex"), SALT_ROUNDS);
  return timingHash;
}

export class AuthService {
  async register(dto: RegisterDto, _requestId?: string) {
    const exists = await repository.emailExists(dto.email);
    if (exists) {
      throw HttpError.conflict("Email already registered");
    }

    // @feature:rbac:start
    const defaultRole = await repository.findRoleByName(DEFAULT_ROLE);
    if (!defaultRole) {
      throw HttpError.internal(
        "Default role not found. Please seed the database.",
      );
    }
    // @feature:rbac:end

    const hashedPassword = await bcrypt.hash(dto.password, SALT_ROUNDS);

    const user = await transactionRunner.run(async (tx) => {
      const created = await repository.createUser(
        {
          email: dto.email,
          password: hashedPassword,
          // @feature:rbac:start
          roleId: defaultRole.id,
          // @feature:rbac:end
        },
        tx,
      );

      // @feature:audit:start
      await auditService.persist({
        action: AuditAction.REGISTER,
        module: USER_MODULE,
        entityId: created.id,
        userId: created.id,
        after: created,
        requestId: _requestId,
        trx: tx,
      });
      // @feature:audit:end

      return created;
    });

    return toAuthUserResponse(user);
  }

  async login(dto: LoginDto, _requestId?: string) {
    const user = await repository.findByEmail(dto.email);
    const isMatch = await bcrypt.compare(
      dto.password,
      user?.password ?? (await dummyPasswordHash()),
    );
    if (!user || user.deletedAt !== null || !isMatch) {
      throw HttpError.unauthorized("Invalid email or password");
    }

    const token = signToken({
      id: user.id,
      email: user.email,
      // @feature:rbac:start
      roleId: user.roleId,
      // @feature:rbac:end
    });
    const refreshToken = createRefreshToken();
    const now = new Date();

    await transactionRunner.run(async (tx) => {
      const familyId = randomUUID();
      const expiresAt = new Date(
        now.getTime() + env.REFRESH_TOKEN_ABSOLUTE_DAYS * DAY_MS,
      );
      await tx.refreshFamily.create({
        data: { id: familyId, userId: user.id, expiresAt },
      });
      await tx.refreshToken.create({
        data: {
          tokenHash: hashRefreshToken(refreshToken),
          familyId,
          userId: user.id,
          expiresAt: idleExpiry(now, expiresAt),
        },
      });
      // @feature:audit:start
      await auditService.persist({
        action: AuditAction.LOGIN,
        module: AUTH_MODULE,
        userId: user.id,
        after: { email: user.email },
        requestId: _requestId,
        trx: tx,
      });
      // @feature:audit:end
    });

    return { token, refreshToken };
  }

  async refresh(
    rawRefreshToken: string,
    _requestId?: string,
  ): Promise<{ token: string; refreshToken: string }> {
    const stored = await prisma.refreshToken.findUnique({
      where: { tokenHash: hashRefreshToken(rawRefreshToken) },
    });
    if (!stored)
      throw HttpError.unauthorized("Invalid or expired refresh token");
    const nextRefreshToken = createRefreshToken();
    const result = await transactionRunner.run(async (tx) => {
      const family = await lockRefreshFamily(tx, stored.familyId);
      const now = new Date();
      const session = await tx.refreshToken.findUnique({
        where: { id: stored.id },
        include: { user: true },
      });
      if (!family || !session) return undefined;
      // @feature:audit:start
      const before = {
        expiresAt: family.expiresAt.toISOString(),
        revoked: Boolean(family.revokedAt),
      };
      // @feature:audit:end
      if (
        family.revokedAt ||
        family.expiresAt <= now ||
        session.revokedAt ||
        session.expiresAt <= now ||
        session.user.deletedAt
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
        await auditService.persist({
          action: AuditAction.REPLAY,
          module: AUTH_MODULE,
          entityId: family.id,
          userId: family.userId,
          before,
          after: { expiresAt: before.expiresAt, revoked: true },
          requestId: _requestId,
          trx: tx,
        });
        // @feature:audit:end
        return undefined;
      }
      // Rotation never extends the family: its expiry is the absolute lifetime.
      await tx.refreshToken.update({
        where: { id: session.id },
        data: { revokedAt: now },
      });
      await tx.refreshToken.create({
        data: {
          tokenHash: hashRefreshToken(nextRefreshToken),
          familyId: family.id,
          userId: family.userId,
          expiresAt: idleExpiry(now, family.expiresAt),
        },
      });
      // @feature:audit:start
      await auditService.persist({
        action: AuditAction.REFRESH,
        module: AUTH_MODULE,
        entityId: family.id,
        userId: family.userId,
        before,
        after: { expiresAt: before.expiresAt, revoked: false },
        requestId: _requestId,
        trx: tx,
      });
      // @feature:audit:end
      return session.user;
    });
    if (!result)
      throw HttpError.unauthorized("Invalid or expired refresh token");
    return {
      token: signToken({
        id: result.id,
        email: result.email,
        // @feature:rbac:start
        roleId: result.roleId,
        // @feature:rbac:end
      }),
      refreshToken: nextRefreshToken,
    };
  }

  async logout(rawRefreshToken: string, _requestId?: string): Promise<void> {
    const stored = await prisma.refreshToken.findUnique({
      where: { tokenHash: hashRefreshToken(rawRefreshToken) },
    });
    if (!stored) {
      // @feature:audit:start
      auditService.noLogoutMutation();
      // @feature:audit:end
      return;
    }
    await transactionRunner.run(async (tx) => {
      const family = await lockRefreshFamily(tx, stored.familyId);
      if (!family || family.revokedAt) {
        // @feature:audit:start
        auditService.noLogoutMutation();
        // @feature:audit:end
        return;
      }
      // @feature:audit:start
      const before = {
        expiresAt: family.expiresAt.toISOString(),
        revoked: false,
      };
      // @feature:audit:end
      const revokedAt = new Date();
      await tx.refreshFamily.update({
        where: { id: family.id },
        data: { revokedAt },
      });
      await tx.refreshToken.updateMany({
        where: { familyId: family.id, revokedAt: null },
        data: { revokedAt },
      });
      // @feature:audit:start
      await auditService.persist({
        action: AuditAction.LOGOUT,
        module: AUTH_MODULE,
        entityId: family.id,
        userId: family.userId,
        before,
        after: { expiresAt: before.expiresAt, revoked: true },
        requestId: _requestId,
        trx: tx,
      });
      // @feature:audit:end
    });
  }

  async me(userId: string): Promise<CurrentUserResponseDto> {
    const user = await repository.findById(userId);
    if (!user) throw HttpError.notFound("User not found");
    return {
      ...toAuthUserResponse(user),
      // @feature:rbac:start
      permissions: await repository.findPermissionNames(user.roleId),
      // @feature:rbac:end
    };
  }
}
