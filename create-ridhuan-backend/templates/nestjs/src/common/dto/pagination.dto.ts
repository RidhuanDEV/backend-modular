import { BadRequestException } from "@nestjs/common";
import { Type } from "class-transformer";
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from "class-validator";

export class PageQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 10;
  @IsOptional() @IsString() @MaxLength(255) search?: string;
  @IsOptional() @IsIn(["asc", "desc"]) orderBy: "asc" | "desc" = "desc";
  /** Each list checks the name against its own columns with sortColumn(). */
  @IsOptional() @IsString() sortBy = "createdAt";
  @IsOptional() @IsString() fields?: string;
}

/** Refuses an unknown column instead of silently sorting by another one. */
export function sortColumn(value: string, allowed: readonly string[]): string {
  if (!allowed.includes(value))
    throw new BadRequestException("Unknown sort column");
  return value;
}

export function fieldsAllowed(
  value: string | undefined,
  allow: readonly string[],
): readonly string[] | undefined {
  if (!value) return undefined;
  const fields = value
    .split(",")
    .map((field) => field.trim())
    .filter(Boolean);
  if (fields.some((field) => !allow.includes(field)))
    throw new BadRequestException("Unknown projection field");
  return fields;
}
