import { IsString, MaxLength, MinLength } from "class-validator";
import { IsOmittable, Trim } from "../../../common/dto/input";
export class CreatePermissionDto {
  @Trim() @IsString() @MinLength(1) @MaxLength(128) name!: string;
}
export class UpdatePermissionDto {
  @IsOmittable()
  @Trim()
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  name?: string;
}
export class PermissionResponseDto {
  id!: string;
  name!: string;
  createdAt!: string;
  updatedAt!: string;
}
