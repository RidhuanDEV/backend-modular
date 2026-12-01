import {
  IsBoolean,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
} from "class-validator";
import { ApiPropertyOptional } from "@nestjs/swagger";

export class NotificationQueryDto {
  @ApiPropertyOptional({
    format: "uuid",
    description: "Previous X-Next-Cursor header",
  })
  @IsOptional()
  @IsUUID()
  cursor?: string;
}

export class CreateNotificationDto {
  @IsUUID() recipientId!: string;
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  @Matches(/^[^\r\n\0]+$/, {
    message: "title must not contain CR, LF, or NUL characters",
  })
  title!: string;
  @IsString() @MinLength(1) @MaxLength(4000) body!: string;
  @IsOptional() @IsBoolean() sendEmail?: boolean;
}

export class NotificationResponseDto {
  id!: string;
  recipientId!: string;
  title!: string;
  body!: string;
  emailStatus!: "NOT_REQUESTED" | "PENDING" | "SENT" | "FAILED";
  readAt!: string | null;
  createdAt!: string;
}
