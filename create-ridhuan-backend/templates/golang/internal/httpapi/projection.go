package httpapi

import (
	"github.com/RidhuanDEV/golang-backend/internal/model"
	"strings"
	"time"
)

type UserResponse struct {
	ID    string `json:"id"`
	Email string `json:"email" format:"email"`
	// @feature:rbac:start
	RoleID string `json:"roleId" format:"uuid"`
	// @feature:rbac:end
	CreatedAt time.Time `json:"createdAt"`
	UpdatedAt time.Time `json:"updatedAt"`
	// @feature:rbac:start
	Role *UserRole `json:"role,omitempty"`
	// @feature:rbac:end
}

type AuthUserResponse struct {
	ID    string `json:"id" format:"uuid"`
	Email string `json:"email" format:"email"`
	// @feature:rbac:start
	RoleID string `json:"roleId" format:"uuid"`
	// @feature:rbac:end
	CreatedAt time.Time `json:"createdAt"`
	UpdatedAt time.Time `json:"updatedAt"`
}

// CurrentUserResponse lists live grants for showing or hiding UI. Every endpoint still checks access.
type CurrentUserResponse struct {
	AuthUserResponse
	// @feature:rbac:start
	Permissions []string `json:"permissions" nullable:"false" doc:"Permission names granted to the user's role"`
	// @feature:rbac:end
}

type TokenResponse struct {
	Token        string `json:"token" doc:"15-minute JWT access token"`
	RefreshToken string `json:"refreshToken,omitempty" required:"false" doc:"Single-use opaque refresh token; omitted when REFRESH_TOKEN_TRANSPORT=cookie"`
	TokenType    string `json:"tokenType" example:"Bearer"`
	ExpiresIn    int64  `json:"expiresIn" example:"900" doc:"Access token lifetime in seconds"`
}

func publicUser(value model.User) UserResponse {
	return UserResponse{
		ID:    value.ID,
		Email: value.Email,
		// @feature:rbac:start
		RoleID: value.RoleID,
		// @feature:rbac:end
		CreatedAt: value.CreatedAt,
		UpdatedAt: value.UpdatedAt,
		// @feature:rbac:start
		Role: value.Role,
		// @feature:rbac:end
	}
}

func publicAuthUser(value model.AuthUser) AuthUserResponse {
	return AuthUserResponse{
		ID:    value.ID,
		Email: value.Email,
		// @feature:rbac:start
		RoleID: value.RoleID,
		// @feature:rbac:end
		CreatedAt: value.CreatedAt,
		UpdatedAt: value.UpdatedAt,
	}
}

func tokenResponse(value model.TokenPair) TokenResponse {
	return TokenResponse{Token: value.AccessToken, RefreshToken: value.RefreshToken, TokenType: "Bearer", ExpiresIn: value.AccessTokenExpiresIn}
}

type UserProjection struct {
	ID    *string `json:"id,omitempty"`
	Email *string `json:"email,omitempty" format:"email"`
	// @feature:rbac:start
	RoleID *string `json:"roleId,omitempty"`
	// @feature:rbac:end
	CreatedAt *time.Time `json:"createdAt,omitempty"`
	UpdatedAt *time.Time `json:"updatedAt,omitempty"`
	// @feature:rbac:start
	Role *UserRole `json:"role,omitempty"`
	// @feature:rbac:end
}

func projectUsers(users []User, fields string) ([]UserProjection, error) {
	selected := map[string]bool{}
	if fields == "" {
		for _, name := range []string{
			"id",
			"email",
			// @feature:rbac:start
			"roleId",
			// @feature:rbac:end
			"createdAt",
			"updatedAt",
			// @feature:rbac:start
			"role",
			// @feature:rbac:end
		} {
			selected[name] = true
		}
	} else {
		for _, name := range strings.Split(fields, ",") {
			name = strings.TrimSpace(name)
			switch name {
			case "id", "email", "createdAt", "updatedAt":
				selected[name] = true
			// @feature:rbac:start
			case "roleId", "role":
				selected[name] = true
			// @feature:rbac:end
			default:
				return nil, badRequest("Invalid fields")
			}
		}
	}
	out := make([]UserProjection, 0, len(users))
	for _, value := range users {
		var row UserProjection
		if selected["id"] {
			row.ID = &value.ID
		}
		if selected["email"] {
			row.Email = &value.Email
		}
		// @feature:rbac:start
		if selected["roleId"] {
			row.RoleID = &value.RoleID
		}
		// @feature:rbac:end
		if selected["createdAt"] {
			row.CreatedAt = &value.CreatedAt
		}
		if selected["updatedAt"] {
			row.UpdatedAt = &value.UpdatedAt
		}
		// @feature:rbac:start
		if selected["role"] {
			row.Role = value.Role
		}
		// @feature:rbac:end
		out = append(out, row)
	}
	return out, nil
}

// @feature:rbac:start
type BaseRole struct {
	ID        string    `json:"id"`
	Name      string    `json:"name"`
	CreatedAt time.Time `json:"createdAt"`
	UpdatedAt time.Time `json:"updatedAt"`
}

func baseRole(value Role) BaseRole {
	return BaseRole{value.ID, value.Name, value.CreatedAt, value.UpdatedAt}
}

// @feature:rbac:end
