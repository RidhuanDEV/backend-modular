package httpapi

import (
	"errors"
	"fmt"
	"net/http"

	"github.com/RidhuanDEV/golang-backend/internal/config"
)

type AuditMode string

const (
	AuditRequired AuditMode = "required"
	AuditOptional AuditMode = "optional"
	AuditNone     AuditMode = "none"
)

type CacheMode string

const (
	CacheRead CacheMode = "read"
	CacheOff  CacheMode = "off"
)

type RateGroup string

const (
	RateAuth     RateGroup = "auth"
	RatePublic   RateGroup = "public"
	RateInternal RateGroup = "internal"
)

type AuditCapability string

const (
	AuditTransaction AuditCapability = "transaction"
	AuditRead        AuditCapability = "read"
	AuditUnsupported AuditCapability = "none"
)

type EndpointID string
type Endpoint struct {
	ID                                        EndpointID
	Method, Path, Module, Summary, Permission string
	Public                                    bool
	Audit                                     AuditMode
	Cache                                     CacheMode
	Rate                                      RateGroup
	Status                                    int
	AuditCapability                           AuditCapability
}

var Definitions = []Endpoint{
	{"health.get", "GET", "/health", "system", "Health check", "", true, AuditNone, CacheOff, RatePublic, 200, AuditRead},
	{"live.get", "GET", "/live", "system", "Process liveness", "", true, AuditNone, CacheOff, RatePublic, 200, AuditRead},
	{"ready.get", "GET", "/ready", "system", "Dependency readiness", "", true, AuditNone, CacheOff, RatePublic, 200, AuditRead},
	{"docs.ui", "GET", "/docs", "docs", "API documentation", "", true, AuditNone, CacheOff, RatePublic, 200, AuditRead},
	{"docs.spec", "GET", "/docs/openapi.json", "docs", "OpenAPI specification", "", true, AuditNone, CacheOff, RatePublic, 200, AuditRead},
	{"docs.moduleSpec", "GET", "/docs/specs/{module}.json", "docs", "Module specification", "", true, AuditNone, CacheOff, RatePublic, 200, AuditRead},
	// @feature:auth:start
	{"auth.register", "POST", "/api/auth/register", "auth", "Register account", "", true, AuditRequired, CacheOff, RateAuth, 201, AuditTransaction},
	{"auth.login", "POST", "/api/auth/login", "auth", "Login", "", true, AuditOptional, CacheOff, RateAuth, 200, AuditTransaction},
	{"auth.refresh", "POST", "/api/auth/refresh", "auth", "Rotate refresh token", "", true, AuditRequired, CacheOff, RateAuth, 200, AuditTransaction},
	{"auth.logout", "POST", "/api/auth/logout", "auth", "Revoke refresh family", "", true, AuditOptional, CacheOff, RateAuth, 204, AuditTransaction},
	{"auth.me", "GET", "/api/auth/me", "auth", "Current user", "", false, AuditNone, CacheOff, RateInternal, 200, AuditRead},
	{"user.list", "GET", "/api/users", "user", "List users", "manage_users", false, AuditNone, CacheRead, RateInternal, 200, AuditRead},
	{"user.get", "GET", "/api/users/{id}", "user", "Get user", "manage_users", false, AuditNone, CacheRead, RateInternal, 200, AuditRead},
	{"user.create", "POST", "/api/users", "user", "Create user", "manage_users", false, AuditRequired, CacheOff, RateInternal, 201, AuditTransaction},
	{"user.update", "PATCH", "/api/users/{id}", "user", "Update user", "manage_users", false, AuditRequired, CacheOff, RateInternal, 200, AuditTransaction},
	{"user.delete", "DELETE", "/api/users/{id}", "user", "Delete user", "manage_users", false, AuditRequired, CacheOff, RateInternal, 204, AuditTransaction},
	// @feature:auth:end
	// @feature:rbac:start
	{"role.list", "GET", "/api/roles", "roles", "List roles", "manage_roles", false, AuditNone, CacheRead, RateInternal, 200, AuditRead},
	{"role.get", "GET", "/api/roles/{id}", "roles", "Get role", "manage_roles", false, AuditNone, CacheRead, RateInternal, 200, AuditRead},
	{"role.create", "POST", "/api/roles", "roles", "Create role", "manage_roles", false, AuditRequired, CacheOff, RateInternal, 201, AuditTransaction},
	{"role.update", "PATCH", "/api/roles/{id}", "roles", "Update role", "manage_roles", false, AuditRequired, CacheOff, RateInternal, 200, AuditTransaction},
	{"role.delete", "DELETE", "/api/roles/{id}", "roles", "Delete role", "manage_roles", false, AuditRequired, CacheOff, RateInternal, 204, AuditTransaction},
	{"role.assignPermissions", "POST", "/api/roles/{id}/permissions", "roles", "Assign permissions", "manage_roles", false, AuditRequired, CacheOff, RateInternal, 200, AuditTransaction},
	{"permission.list", "GET", "/api/permissions", "permissions", "List permissions", "manage_permissions", false, AuditNone, CacheRead, RateInternal, 200, AuditRead},
	{"permission.get", "GET", "/api/permissions/{id}", "permissions", "Get permission", "manage_permissions", false, AuditNone, CacheRead, RateInternal, 200, AuditRead},
	{"permission.create", "POST", "/api/permissions", "permissions", "Create permission", "manage_permissions", false, AuditRequired, CacheOff, RateInternal, 201, AuditTransaction},
	{"permission.update", "PATCH", "/api/permissions/{id}", "permissions", "Update permission", "manage_permissions", false, AuditRequired, CacheOff, RateInternal, 200, AuditTransaction},
	{"permission.delete", "DELETE", "/api/permissions/{id}", "permissions", "Delete permission", "manage_permissions", false, AuditRequired, CacheOff, RateInternal, 204, AuditTransaction},
	// @feature:rbac:end
	// @feature:uploads:start
	{"upload.create", "POST", "/api/upload", "upload", "Upload file", "manage_uploads", false, AuditRequired, CacheOff, RateInternal, 201, AuditTransaction},
	{"upload.get", "GET", "/api/upload/{id}", "upload", "Get file metadata", "manage_uploads", false, AuditNone, CacheOff, RateInternal, 200, AuditRead},
	// @feature:uploads:end
	// @feature:notifications:start
	{"notification.create", "POST", "/api/notifications", "notifications", "Create notification", "manage_notifications", false, AuditRequired, CacheOff, RateInternal, 201, AuditTransaction},
	{"notification.list", "GET", "/api/notifications", "notifications", "List own notifications", "", false, AuditNone, CacheOff, RateInternal, 200, AuditRead},
	{"notification.read", "PATCH", "/api/notifications/{id}/read", "notifications", "Mark own notification read", "", false, AuditRequired, CacheOff, RateInternal, 200, AuditTransaction},
	{"notification.stream", "GET", "/api/notifications/stream", "notifications", "Stream own notifications", "", false, AuditNone, CacheOff, RateInternal, 200, AuditUnsupported},
	// @feature:notifications:end
}

func Resolve(c config.Config) (map[EndpointID]Endpoint, error) {
	result := make(map[EndpointID]Endpoint, len(Definitions))
	routes := map[string]struct{}{}
	for _, base := range Definitions {
		if _, exists := result[base.ID]; exists {
			return nil, fmt.Errorf("duplicate endpoint ID %s", base.ID)
		}
		key := base.Method + " " + base.Path
		if _, exists := routes[key]; exists {
			return nil, fmt.Errorf("duplicate route %s", key)
		}
		routes[key] = struct{}{}
		if _, ok := c.Rates[string(base.Rate)]; !ok {
			return nil, fmt.Errorf("missing rate group for %s", base.ID)
		}
		if override, ok := c.Policies[string(base.ID)]; ok {
			if override.Audit != "" {
				mode := AuditMode(override.Audit)
				if mode != AuditRequired && mode != AuditOptional && mode != AuditNone {
					return nil, fmt.Errorf("invalid audit policy for %s", base.ID)
				}
				if base.AuditCapability != AuditTransaction && mode == AuditRequired {
					return nil, fmt.Errorf("required GET audit producer missing for %s", base.ID)
				}
				if mode != AuditNone && base.AuditCapability == AuditUnsupported {
					return nil, fmt.Errorf("audit producer missing for %s", base.ID)
				}
				base.Audit = mode
			}
			if override.RateLimit != "" {
				group := RateGroup(override.RateLimit)
				if _, found := c.Rates[string(group)]; !found {
					return nil, fmt.Errorf("invalid rate group for %s", base.ID)
				}
				base.Rate = group
			}
			if override.Cache != "" {
				mode := CacheMode(override.Cache)
				if mode != CacheRead && mode != CacheOff {
					return nil, fmt.Errorf("invalid cache policy for %s", base.ID)
				}
				if base.Method != http.MethodGet && mode == CacheRead {
					return nil, errors.New("cache read only allowed for GET")
				}
				// File metadata needs a fresh uploader or root authorization check.
				if base.ID != "upload.get" {
					base.Cache = mode
				}
			}
		}
		result[base.ID] = base
	}
	for id := range c.Policies {
		if _, found := result[EndpointID(id)]; !found {
			return nil, fmt.Errorf("unknown endpoint policy override %s", id)
		}
	}
	return result, nil
}
