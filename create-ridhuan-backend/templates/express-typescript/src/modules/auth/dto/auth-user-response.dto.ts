export interface AuthUserResponseDto {
  id: string;
  email: string;
  // @feature:rbac:start
  roleId: string;
  // @feature:rbac:end
  createdAt: string;
  updatedAt: string;
}

export interface CurrentUserResponseDto {
  id: string;
  email: string;
  // @feature:rbac:start
  roleId: string;
  /** Live grants for showing or hiding UI. Every endpoint still checks access. */
  permissions: string[];
  // @feature:rbac:end
  createdAt: string;
  updatedAt: string;
}
