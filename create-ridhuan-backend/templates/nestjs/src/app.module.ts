import "./config/load-env";
import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import {
  APP_FILTER,
  APP_GUARD,
  // @feature:audit:start
  APP_INTERCEPTOR,
  // @feature:audit:end
} from "@nestjs/core";
import { CommonModule } from "./common/common.module";
import {
  // @feature:auth:start
  AccessGuard,
  // @feature:auth:end
  PreAuthRateGuard,
} from "./common/auth/access.guard";
// @feature:audit:start
import { ReadAuditInterceptor } from "./common/audit/read-audit.interceptor";
// @feature:audit:end
import { HttpExceptionFilter } from "./common/http/http-exception.filter";
import { validateEnvironment } from "./config/env.validation";
// @feature:auth:start
import { AuthModule } from "./modules/auth/auth.module";
// @feature:auth:end
import { DocsModule } from "./modules/docs/docs.module";
// @feature:rbac:start
import { PermissionsModule } from "./modules/permissions/permissions.module";
import { RolesModule } from "./modules/roles/roles.module";
// @feature:rbac:end
import { SystemModule } from "./modules/system/system.module";
// @feature:uploads:start
import { UploadsModule } from "./modules/uploads/uploads.module";
// @feature:uploads:end
// @feature:auth:start
import { UsersModule } from "./modules/users/users.module";
// @feature:auth:end
// @feature:notifications:start
import { NotificationsModule } from "./modules/notifications/notifications.module";
// @feature:notifications:end
import { DatabaseModule } from "./platform/database/database.module";
// @feature:redis:start
import { RedisModule } from "./platform/redis/redis.module";
// @feature:redis:end
// @feature:email-worker:start
import { MailModule } from "./platform/mail/mail.module";
// @feature:email-worker:end

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      ignoreEnvFile: true,
      validate: validateEnvironment,
    }),
    CommonModule,
    DatabaseModule,
    // @feature:redis:start
    RedisModule,
    // @feature:redis:end
    // @feature:email-worker:start
    MailModule,
    // @feature:email-worker:end
    SystemModule,
    DocsModule,
    // @feature:auth:start
    AuthModule,
    UsersModule,
    // @feature:auth:end
    // @feature:rbac:start
    RolesModule,
    PermissionsModule,
    // @feature:rbac:end
    // @feature:uploads:start
    UploadsModule,
    // @feature:uploads:end
    // @feature:notifications:start
    NotificationsModule,
    // @feature:notifications:end
  ],
  providers: [
    { provide: APP_FILTER, useClass: HttpExceptionFilter },
    { provide: APP_GUARD, useClass: PreAuthRateGuard },
    // @feature:auth:start
    { provide: APP_GUARD, useClass: AccessGuard },
    // @feature:auth:end
    // @feature:audit:start
    { provide: APP_INTERCEPTOR, useClass: ReadAuditInterceptor },
    // @feature:audit:end
  ],
})
export class AppModule {}
