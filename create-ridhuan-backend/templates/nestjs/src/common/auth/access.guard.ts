import {
  CanActivate,
  ExecutionContext,
  // @feature:rbac:start
  ForbiddenException,
  // @feature:rbac:end
  Injectable,
  // @feature:auth:start
  UnauthorizedException,
  // @feature:auth:end
} from "@nestjs/common";
// @feature:auth:start
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
// @feature:auth:end
import { Reflector } from "@nestjs/core";
// @feature:auth:start
import type { AppConfig } from "../../config/env.validation";
import { PrismaService } from "../../platform/database/prisma.service";
// @feature:auth:end
import {
  ENDPOINT_ID_METADATA,
  EndpointPolicyService,
  type EndpointId,
} from "../endpoint/endpoint.registry";
import type {
  // @feature:auth:start
  Actor,
  // @feature:auth:end
  ApiRequest,
} from "../http/request-context";
import { RateLimitService } from "../rate-limit/rate-limit.service";
// @feature:redis && auth:start
import { AccessCacheService } from "../cache/access-cache.service";
// @feature:redis && auth:end

// @feature:auth:start
interface AccessClaims {
  sub: string;
  tokenUse: string;
  iss: string;
  aud: string | string[];
  exp: number;
}
// @feature:auth:end

@Injectable()
export class PreAuthRateGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly policy: EndpointPolicyService,
    private readonly rate: RateLimitService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const id = this.reflector.get<EndpointId>(
      ENDPOINT_ID_METADATA,
      context.getHandler(),
    );
    if (!id) throw new Error("Missing endpoint ID metadata");
    const request = context.switchToHttp().getRequest<ApiRequest>();
    request.endpointId = id;
    if (id === "health.get" || id === "live.get" || id === "ready.get")
      return true;
    const policy = this.policy.for(id);
    // Authenticated endpoints are throttled per user in AccessGuard, after the
    // token is verified and before any database access. Charge each request once.
    if (!policy.public) return true;
    const address = request.ip || request.socket.remoteAddress || "unknown";
    await this.rate.consume(
      policy.rateLimit === "auth" ? "auth" : "public",
      address,
    );
    return true;
  }
}

// @feature:auth:start
@Injectable()
export class AccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly policy: EndpointPolicyService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService<AppConfig, true>,
    private readonly prisma: PrismaService,
    private readonly rate: RateLimitService,
    // @feature:redis:start
    private readonly access: AccessCacheService,
    // @feature:redis:end
  ) {}

  private async loadUser(id: string): Promise<Omit<Actor, "id"> | null> {
    return this.prisma.user.findFirst({
      where: { id, deletedAt: null },
      select: {
        email: true,
        // @feature:rbac:start
        roleId: true,
        // @feature:rbac:end
      },
    });
  }

  // @feature:rbac:start
  private async loadPermissions(roleId: string): Promise<string[]> {
    const grants = await this.prisma.rolePermission.findMany({
      where: { roleId },
      select: { permission: { select: { name: true } } },
    });
    return grants.map((grant) => grant.permission.name);
  }
  // @feature:rbac:end

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const id = this.reflector.get<EndpointId>(
      ENDPOINT_ID_METADATA,
      context.getHandler(),
    );
    if (!id) throw new Error("Missing endpoint ID metadata");
    const policy = this.policy.for(id);
    if (policy.public) return true;
    const request = context.switchToHttp().getRequest<ApiRequest>();
    const header = request.header("authorization");
    if (!header?.startsWith("Bearer "))
      throw new UnauthorizedException("Bearer token required");
    let claims: AccessClaims;
    try {
      claims = await this.jwt.verifyAsync<AccessClaims>(header.slice(7), {
        secret: this.config.get("JWT_SECRET", { infer: true }),
        algorithms: ["HS256"],
        issuer: this.config.get("JWT_ISSUER", { infer: true }),
        audience: this.config.get("JWT_AUDIENCE", { infer: true }),
      });
    } catch {
      throw new UnauthorizedException("Invalid access token");
    }
    if (
      claims.tokenUse !== "access" ||
      !claims.sub ||
      !Number.isInteger(claims.exp)
    )
      throw new UnauthorizedException("Invalid access token");
    if (policy.rateLimit === "internal")
      await this.rate.consume("internal", claims.sub);
    else
      await this.rate.consume(
        policy.rateLimit,
        request.ip || request.socket.remoteAddress || "unknown",
      );
    const readUser = () => this.loadUser(claims.sub);
    const source = { user: readUser };
    // @feature:redis:start
    if (!policy.live)
      source.user = () => this.access.users.get(claims.sub, readUser);
    // @feature:redis:end
    const user = await source.user();
    if (!user) throw new UnauthorizedException("User no longer active");
    const actor: Actor = {
      id: claims.sub,
      email: user.email,
      // @feature:rbac:start
      roleId: user.roleId,
      // @feature:rbac:end
    };
    request.actor = actor;
    request.accessExpiresAt = claims.exp * 1000;
    // @feature:rbac:start
    if (policy.permission) {
      const readGrants = () => this.loadPermissions(actor.roleId);
      const grants: { names: () => Promise<string[] | null> } = {
        names: readGrants,
      };
      // @feature:redis:start
      if (!policy.live)
        grants.names = () => this.access.roles.get(actor.roleId, readGrants);
      // @feature:redis:end
      if (!(await grants.names())?.includes(policy.permission))
        throw new ForbiddenException("Permission denied");
    }
    // @feature:rbac:end
    return true;
  }
}
// @feature:auth:end
