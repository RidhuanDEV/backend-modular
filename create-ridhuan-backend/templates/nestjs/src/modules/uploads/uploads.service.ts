import { BadRequestException, Injectable, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { Express } from "express";
import type { Prisma } from "../../generated/prisma/client";
import type { AppConfig } from "../../config/env.validation";
// @feature:audit:start
import { AuditService } from "../../common/audit/audit.service";
// @feature:audit:end
// @feature:redis:start
import { CacheService, isRecord } from "../../common/cache/cache.service";
// @feature:redis:end
// @feature:audit || redis:start
import { EndpointPolicyService } from "../../common/endpoint/endpoint.registry";
// @feature:audit || redis:end
import type { Actor } from "../../common/http/request-context";
import { PrismaService } from "../../platform/database/prisma.service";
import { StorageService } from "../../platform/storage/storage.service";
import type { UploadResponseDto } from "./dto/upload.dto";
// @feature:rbac:start
import { isRootRole } from "../../common/auth/privilege";
// @feature:rbac:end

export function sanitizeOriginalName(raw: string): string {
  const withoutControl = raw.replace(/[\u0000-\u001f\u007f]/g, "");
  const base = withoutControl.split(/[/\\]/).pop() ?? "";
  const cleaned = base.trim();
  if (!cleaned || cleaned === "." || cleaned === "..") {
    return "upload";
  }
  return cleaned.slice(0, 255);
}

// @feature:redis:start
interface CachedUpload {
  uploaderId: string | null;
  upload: UploadResponseDto;
}
function isCachedUpload(value: unknown): value is CachedUpload {
  return (
    isRecord(value) &&
    (typeof value.uploaderId === "string" || value.uploaderId === null) &&
    isRecord(value.upload) &&
    typeof value.upload.id === "string" &&
    typeof value.upload.originalName === "string" &&
    typeof value.upload.mimeType === "string" &&
    typeof value.upload.size === "number" &&
    typeof value.upload.storage === "string" &&
    typeof value.upload.status === "string" &&
    typeof value.upload.createdAt === "string"
  );
}
// @feature:redis:end

function inspect(buffer: Buffer): string | undefined {
  if (buffer.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return "image/png";
  if (buffer.length >= 4 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff && buffer[buffer.length - 2] === 0xff && buffer[buffer.length - 1] === 0xd9) return "image/jpeg";
  if (buffer.subarray(0, 5).toString() === "%PDF-") return "application/pdf";
  return undefined;
}
function mapUpload(value: { id: string; originalName: string; mimeType: string; size: number; storage: string; status: string; createdAt: Date }): UploadResponseDto {
  return { id: value.id, originalName: value.originalName, mimeType: value.mimeType, size: value.size,
    storage: value.storage, status: value.status, createdAt: value.createdAt.toISOString() };
}
@Injectable()
export class UploadsService {
  constructor(
    private readonly config: ConfigService<AppConfig, true>,
    private readonly storage: StorageService,
    private readonly prisma: PrismaService,
    // @feature:audit:start
    private readonly audit: AuditService,
    // @feature:audit:end
    // @feature:audit || redis:start
    private readonly policy: EndpointPolicyService,
    // @feature:audit || redis:end
    // @feature:redis:start
    private readonly cache: CacheService,
    // @feature:redis:end
  ) {}

  private async canRead(uploaderId: string | null, actor: Actor): Promise<boolean> {
    if (uploaderId === actor.id) return true;
    // @feature:rbac:start
    return isRootRole(this.prisma, actor.roleId);
    // @feature:rbac:else
    return false;
    // @feature:rbac:end
  }

  async create(file: Express.Multer.File | undefined, actor: Actor, requestId?: string): Promise<UploadResponseDto> {
    if (!this.config.get("UPLOAD_ENABLED", { infer: true })) throw new ServiceUnavailableException("Upload is disabled");
    if (!file?.buffer?.length) throw new BadRequestException("Multipart field file is required");
    const max = this.config.get("UPLOAD_MAX_BYTES", { infer: true });
    if (file.buffer.length > max) throw new BadRequestException("File too large");
    const mime = inspect(file.buffer);
    if (!mime || mime !== file.mimetype || !this.config.get("UPLOAD_ALLOWED_MIME", { infer: true }).includes(mime)) {
      throw new BadRequestException("File signature or MIME type is not allowed");
    }
    const stored = await this.storage.put(file.buffer, mime);
    const execute = (tx: Prisma.TransactionClient) =>
      tx.storedFile.create({
        data: {
          storage: stored.storage,
          objectKey: stored.key,
          originalName: sanitizeOriginalName(file.originalname),
          mimeType: mime,
          size: file.buffer.length,
          uploaderId: actor.id,
        },
      });
    try {
      const value = await (async () => {
        // @feature:audit:start
        return this.audit.transact(async (tx) => {
          const next = await execute(tx);
          return [
            next,
            {
              endpointId: "upload.create",
              policy: this.policy.for("upload.create"),
              actor,
              behavior: "created",
              module: "upload",
              entityId: next.id,
              after: {
                id: next.id,
                originalName: next.originalName,
                mimeType: mime,
                size: next.size,
              },
              ...(requestId ? { requestId } : {}),
            },
          ] as const;
        });
        // @feature:audit:else
        return this.prisma.$transaction(execute);
        // @feature:audit:end
      })();
      return mapUpload(value);
    } catch (error) {
      await this.storage.delete(stored.key, stored.storage).catch(() => undefined);
      throw error;
    }
  }
  async get(id: string, actor: Actor): Promise<UploadResponseDto> {
    // @feature:redis:start
    const key = `uploads:file:${id}`;
    if (this.policy.for("upload.get").cache === "read") {
      const cached = await this.cache.get(key, isCachedUpload);
      if (cached) {
        if (!(await this.canRead(cached.uploaderId, actor))) {
          throw new NotFoundException("Upload not found");
        }
        return cached.upload;
      }
    }
    // @feature:redis:end
    const value = await this.prisma.storedFile.findUnique({ where: { id } });
    // Only the uploader and root users may read a file; 404 hides whether it exists.
    if (!value || !(await this.canRead(value.uploaderId, actor)))
      throw new NotFoundException("Upload not found");
    const result = mapUpload(value);
    // @feature:redis:start
    if (this.policy.for("upload.get").cache === "read") {
      await this.cache.set<CachedUpload>(key, {
        uploaderId: value.uploaderId,
        upload: result,
      });
    }
    // @feature:redis:end
    return result;
  }
}
