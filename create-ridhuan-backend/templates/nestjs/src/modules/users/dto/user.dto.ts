import {
  IsEmail,
  IsString,
  // @feature:rbac:start
  IsUUID,
  // @feature:rbac:end
  MaxLength,
  MinLength,
} from "class-validator";
import { IsOmittable } from "../../../common/dto/input";
import { MaxUtf8Bytes } from "../../../common/dto/password";

export class CreateUserDto {
  @IsEmail() @MaxLength(255) email!: string;
  @IsString() @MinLength(6) @MaxLength(128) @MaxUtf8Bytes(72) password!: string;
  // @feature:rbac:start
  @IsUUID() roleId!: string;
  // @feature:rbac:end
}
export class UpdateUserDto {
  @IsOmittable() @IsEmail() @MaxLength(255) email?: string;
  // @feature:rbac:start
  @IsOmittable() @IsUUID() roleId?: string;
  // @feature:rbac:end
}
export class UserResponseDto {
  id!: string;
  email!: string;
  // @feature:rbac:start
  roleId!: string;
  role!: {
    id: string;
    name: string;
    permissions: { id: string; name: string }[];
  };
  // @feature:rbac:end
  createdAt!: string;
  updatedAt!: string;
}
