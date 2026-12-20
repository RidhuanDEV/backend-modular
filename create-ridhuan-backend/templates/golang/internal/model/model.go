package model

// @feature:auth || rbac || uploads:start
import "time"

// @feature:auth || rbac || uploads:end

type Pagination struct {
	Page        int  `json:"page"`
	Limit       int  `json:"limit"`
	TotalItems  int  `json:"totalItems"`
	TotalPages  int  `json:"totalPages"`
	HasNextPage bool `json:"hasNextPage"`
	HasPrevPage bool `json:"hasPrevPage"`
}

type Actor struct {
	ID, Email string
	// @feature:rbac:start
	RoleID string
	// @feature:rbac:end
	// @feature:auth:start
	ExpiresAt time.Time
	// @feature:auth:end
}

// @feature:auth:start
type User struct {
	ID    string `json:"id"`
	Email string `json:"email"`
	// @feature:rbac:start
	RoleID string `json:"roleId"`
	// @feature:rbac:end
	CreatedAt time.Time `json:"createdAt"`
	UpdatedAt time.Time `json:"updatedAt"`
	// @feature:rbac:start
	Role *UserRole `json:"role,omitempty"`
	// @feature:rbac:end
}
type AuthUser struct {
	ID    string `json:"id"`
	Email string `json:"email"`
	// @feature:rbac:start
	RoleID string `json:"roleId"`
	// @feature:rbac:end
	DeletedAt *time.Time `json:"deletedAt"`
	CreatedAt time.Time  `json:"createdAt"`
	UpdatedAt time.Time  `json:"updatedAt"`
}

// @feature:auth:end

// @feature:rbac:start
type UserRole struct {
	ID          string            `json:"id"`
	Name        string            `json:"name"`
	Permissions []NamedPermission `json:"permissions"`
}
type NamedPermission struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}
type Role struct {
	ID          string           `json:"id"`
	Name        string           `json:"name"`
	CreatedAt   time.Time        `json:"createdAt"`
	UpdatedAt   time.Time        `json:"updatedAt"`
	Permissions []RolePermission `json:"permissions"`
}
type RolePermission struct {
	Permission NamedPermission `json:"permission"`
}
type Permission struct {
	ID        string    `json:"id"`
	Name      string    `json:"name"`
	CreatedAt time.Time `json:"createdAt"`
	UpdatedAt time.Time `json:"updatedAt"`
}

// @feature:rbac:end

// @feature:uploads:start
type StoredFile struct {
	ID           string    `json:"id"`
	OriginalName string    `json:"originalName"`
	MIMEType     string    `json:"mimeType"`
	Size         int64     `json:"size"`
	CreatedAt    time.Time `json:"createdAt"`
}

// @feature:uploads:end

// @feature:auth:start
type TokenPair struct {
	AccessToken           string
	RefreshToken          string
	AccessTokenExpiresIn  int64
	RefreshTokenExpiresAt time.Time
}

// @feature:auth:end

type Status struct {
	Status string `json:"status"`
}

// @feature:rbac:start
type NameBody struct {
	Name string `json:"name" minLength:"1" maxLength:"128"`
}

// @feature:rbac:end

// @feature:auth:start
type Credentials struct {
	Email    string `json:"email" format:"email" maxLength:"255"`
	Password string `json:"password" minLength:"1"`
}
type CreateUserBody struct {
	Email    string `json:"email" format:"email" maxLength:"255"`
	Password string `json:"password" minLength:"6"`
	// @feature:rbac:start
	RoleID string `json:"roleId" format:"uuid"`
	// @feature:rbac:end
}
type UpdateUserBody struct {
	Email *string `json:"email,omitempty" format:"email" maxLength:"255"`
	// @feature:rbac:start
	RoleID *string `json:"roleId,omitempty" format:"uuid"`
	// @feature:rbac:end
}

// @feature:auth:end

// @feature:rbac:start
type PermissionAssignment struct {
	PermissionIDs []string `json:"permissionIds" minItems:"1" uniqueItems:"true"`
}

// @feature:rbac:end
