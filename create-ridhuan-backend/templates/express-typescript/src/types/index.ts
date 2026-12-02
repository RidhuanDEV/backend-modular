// @feature:auth:start
export interface JwtUserPayload {
  id: string;
  email: string;
  // @feature:rbac:start
  roleId: string;
  // @feature:rbac:end
  exp?: number;
}
// @feature:auth:end

export interface PaginationMeta {
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
}
