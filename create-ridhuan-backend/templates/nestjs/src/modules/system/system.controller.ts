import { Controller, Get, HttpException, HttpStatus } from "@nestjs/common";
// @feature:redis:start
import { ConfigService } from "@nestjs/config";
// @feature:redis:end
import { ApiTags } from "@nestjs/swagger";
// @feature:redis:start
import type { AppConfig } from "../../config/env.validation";
// @feature:redis:end
import { Endpoint } from "../../common/endpoint/endpoint.registry";
import { success, type Success } from "../../common/http/response";
import { PrismaService } from "../../platform/database/prisma.service";
// @feature:redis:start
import { RedisService } from "../../platform/redis/redis.service";
// @feature:redis:end

@ApiTags("system")
@Controller()
export class SystemController {
  constructor(
    private readonly prisma: PrismaService,
    // @feature:redis:start
    private readonly redis: RedisService,
    private readonly config: ConfigService<AppConfig, true>,
    // @feature:redis:end
  ) {}
  @Get("health")
  @Endpoint("health.get")
  health(): Success<{ status: string }> {
    return success({ status: "ok" });
  }
  @Get("live")
  @Endpoint("live.get")
  live(): Success<{ status: string }> {
    return success({ status: "live" });
  }
  @Get("ready")
  @Endpoint("ready.get")
  async ready(): Promise<Success<{ status: string }>> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      // @feature:redis:start
      if (
        this.config.get("RATE_LIMIT_STORE", { infer: true }) === "redis" &&
        !(await this.redis.ping())
      )
        throw new Error("Redis unavailable");
      // @feature:redis:end
      return success({ status: "ready" });
    } catch {
      throw new HttpException(
        "Dependency unavailable",
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
  }
}
