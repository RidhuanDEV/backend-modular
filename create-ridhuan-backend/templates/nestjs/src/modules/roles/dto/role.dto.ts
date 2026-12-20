import {
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from "class-validator";
import { IsOmittable, Trim } from "../../../common/dto/input";

export class CreateRoleDto {
  @Trim() @IsString() @MinLength(1) @MaxLength(64) name!: string;
}
export class UpdateRoleDto {
  @IsOmittable() @Trim() @IsString() @MinLength(1) @MaxLength(64) name?: string;
}
export class AssignPermissionsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayUnique()
  @IsUUID("all", { each: true })
  permissionIds!: string[];
}
export class RoleResponseDto {
  id!: string;
  name!: string;
  /** `permission` is the shape shared across the template family; `id` and `name` stay for existing clients. */
  permissions!: {
    id: string;
    name: string;
    permission: { id: string; name: string };
  }[];
  createdAt!: string;
  updatedAt!: string;
}
