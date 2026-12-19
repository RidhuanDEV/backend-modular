import {
  ArrayMinSize,
  IsArray,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from "class-validator";

export class CreateRoleDto {
  @IsString() @MinLength(1) @MaxLength(64) name!: string;
}
export class UpdateRoleDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(64) name?: string;
}
export class AssignPermissionsDto {
  @IsArray()
  @ArrayMinSize(1)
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
