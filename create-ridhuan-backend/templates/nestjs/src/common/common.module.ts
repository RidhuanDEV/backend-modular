import { Global, Module } from "@nestjs/common";
// @feature:auth:start
import { JwtModule } from "@nestjs/jwt";
// @feature:auth:end
// @feature:audit:start
import { AuditService } from "./audit/audit.service";
// @feature:audit:end
// @feature:redis && auth:start
import { AccessCacheService } from "./cache/access-cache.service";
// @feature:redis && auth:end
// @feature:redis:start
import { CacheService } from "./cache/cache.service";
// @feature:redis:end
import { EndpointPolicyService } from "./endpoint/endpoint.registry";
// @feature:notifications:start
import { NotificationStreamShutdown } from "./http/notification-stream";
// @feature:notifications:end
import { RateLimitService } from "./rate-limit/rate-limit.service";

@Global()
@Module({
  // @feature:auth:start
  imports: [JwtModule.register({ global: true })],
  // @feature:auth:end
  providers: [
    EndpointPolicyService,
    // @feature:audit:start
    AuditService,
    // @feature:audit:end
    // @feature:redis:start
    CacheService,
    // @feature:redis:end
    // @feature:redis && auth:start
    AccessCacheService,
    // @feature:redis && auth:end
    RateLimitService,
    // @feature:notifications:start
    NotificationStreamShutdown,
    // @feature:notifications:end
  ],
  exports: [
    EndpointPolicyService,
    // @feature:audit:start
    AuditService,
    // @feature:audit:end
    // @feature:redis:start
    CacheService,
    // @feature:redis:end
    // @feature:redis && auth:start
    AccessCacheService,
    // @feature:redis && auth:end
    RateLimitService,
    // @feature:auth:start
    JwtModule,
    // @feature:auth:end
  ],
})
export class CommonModule {}
