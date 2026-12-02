// @feature:rbac:start
export interface RoleWithPermissionsDto {
  id: string;
  name: string;
  permissions?:
    | Array<{
        id: string;
        name: string;
      }>
    | undefined;
}
// @feature:rbac:end

export interface UserResponseDto {
  id: string;
  email: string;
  // @feature:rbac:start
  roleId: string;
  role?: RoleWithPermissionsDto | undefined;
  // @feature:rbac:end
  /** ISO 8601 string — matches the actual JSON serialisation over HTTP. */
  createdAt: string;
  updatedAt: string;
}

export type UserResponseProjection = Partial<UserResponseDto>;
