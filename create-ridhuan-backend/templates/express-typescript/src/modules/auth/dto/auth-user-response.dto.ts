export interface AuthUserResponseDto {
  id: string;
  email: string;
  // @feature:rbac:start
  roleId: string;
  // @feature:rbac:end
  createdAt: string;
  updatedAt: string;
}
