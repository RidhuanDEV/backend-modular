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
	// Live checks the user and permissions in the database on every call instead of the access
	// cache. Set it on sensitive endpoints such as access changes, payments or refunds.
	Live bool
}

var Definitions = []Endpoint{
	{ID: "health.get", Method: "GET", Path: "/health", Module: "system", Summary: "Health check", Public: true, Audit: AuditNone, Cache: CacheOff, Rate: RatePublic, Status: 200, AuditCapability: AuditRead},
	{ID: "live.get", Method: "GET", Path: "/live", Module: "system", Summary: "Process liveness", Public: true, Audit: AuditNone, Cache: CacheOff, Rate: RatePublic, Status: 200, AuditCapability: AuditRead},
	{ID: "ready.get", Method: "GET", Path: "/ready", Module: "system", Summary: "Dependency readiness", Public: true, Audit: AuditNone, Cache: CacheOff, Rate: RatePublic, Status: 200, AuditCapability: AuditRead},
	{ID: "docs.ui", Method: "GET", Path: "/docs", Module: "docs", Summary: "API documentation", Public: true, Audit: AuditNone, Cache: CacheOff, Rate: RatePublic, Status: 200, AuditCapability: AuditRead},
	{ID: "docs.spec", Method: "GET", Path: "/docs/openapi.json", Module: "docs", Summary: "OpenAPI specification", Public: true, Audit: AuditNone, Cache: CacheOff, Rate: RatePublic, Status: 200, AuditCapability: AuditRead},
	{ID: "docs.moduleSpec", Method: "GET", Path: "/docs/specs/{module}.json", Module: "docs", Summary: "Module specification", Public: true, Audit: AuditNone, Cache: CacheOff, Rate: RatePublic, Status: 200, AuditCapability: AuditRead},
	// @feature:auth:start
	{ID: "auth.register", Method: "POST", Path: "/api/auth/register", Module: "auth", Summary: "Register account", Public: true, Audit: AuditRequired, Cache: CacheOff, Rate: RateAuth, Status: 201, AuditCapability: AuditTransaction},
	{ID: "auth.login", Method: "POST", Path: "/api/auth/login", Module: "auth", Summary: "Login", Public: true, Audit: AuditOptional, Cache: CacheOff, Rate: RateAuth, Status: 200, AuditCapability: AuditTransaction},
	{ID: "auth.refresh", Method: "POST", Path: "/api/auth/refresh", Module: "auth", Summary: "Rotate refresh token", Public: true, Audit: AuditRequired, Cache: CacheOff, Rate: RateAuth, Status: 200, AuditCapability: AuditTransaction},
	{ID: "auth.logout", Method: "POST", Path: "/api/auth/logout", Module: "auth", Summary: "Revoke refresh family", Public: true, Audit: AuditOptional, Cache: CacheOff, Rate: RateAuth, Status: 204, AuditCapability: AuditTransaction},
	{ID: "auth.me", Method: "GET", Path: "/api/auth/me", Module: "auth", Summary: "Current user", Audit: AuditNone, Cache: CacheOff, Rate: RateInternal, Status: 200, AuditCapability: AuditRead},
	{ID: "user.list", Method: "GET", Path: "/api/users", Module: "user", Summary: "List users", Permission: "manage_users", Audit: AuditNone, Cache: CacheRead, Rate: RateInternal, Status: 200, AuditCapability: AuditRead},
	{ID: "user.get", Method: "GET", Path: "/api/users/{id}", Module: "user", Summary: "Get user", Permission: "manage_users", Audit: AuditNone, Cache: CacheRead, Rate: RateInternal, Status: 200, AuditCapability: AuditRead},
	{ID: "user.create", Method: "POST", Path: "/api/users", Module: "user", Summary: "Create user", Permission: "manage_users", Audit: AuditRequired, Cache: CacheOff, Rate: RateInternal, Status: 201, AuditCapability: AuditTransaction, Live: true},
	{ID: "user.update", Method: "PATCH", Path: "/api/users/{id}", Module: "user", Summary: "Update user", Permission: "manage_users", Audit: AuditRequired, Cache: CacheOff, Rate: RateInternal, Status: 200, AuditCapability: AuditTransaction, Live: true},
	{ID: "user.delete", Method: "DELETE", Path: "/api/users/{id}", Module: "user", Summary: "Delete user", Permission: "manage_users", Audit: AuditRequired, Cache: CacheOff, Rate: RateInternal, Status: 204, AuditCapability: AuditTransaction, Live: true},
	// @feature:auth:end
	// @feature:rbac:start
	{ID: "role.list", Method: "GET", Path: "/api/roles", Module: "roles", Summary: "List roles", Permission: "manage_roles", Audit: AuditNone, Cache: CacheRead, Rate: RateInternal, Status: 200, AuditCapability: AuditRead},
	{ID: "role.get", Method: "GET", Path: "/api/roles/{id}", Module: "roles", Summary: "Get role", Permission: "manage_roles", Audit: AuditNone, Cache: CacheRead, Rate: RateInternal, Status: 200, AuditCapability: AuditRead},
	{ID: "role.create", Method: "POST", Path: "/api/roles", Module: "roles", Summary: "Create role", Permission: "manage_roles", Audit: AuditRequired, Cache: CacheOff, Rate: RateInternal, Status: 201, AuditCapability: AuditTransaction, Live: true},
	{ID: "role.update", Method: "PATCH", Path: "/api/roles/{id}", Module: "roles", Summary: "Update role", Permission: "manage_roles", Audit: AuditRequired, Cache: CacheOff, Rate: RateInternal, Status: 200, AuditCapability: AuditTransaction, Live: true},
	{ID: "role.delete", Method: "DELETE", Path: "/api/roles/{id}", Module: "roles", Summary: "Delete role", Permission: "manage_roles", Audit: AuditRequired, Cache: CacheOff, Rate: RateInternal, Status: 204, AuditCapability: AuditTransaction, Live: true},
	{ID: "role.assignPermissions", Method: "POST", Path: "/api/roles/{id}/permissions", Module: "roles", Summary: "Assign permissions", Permission: "manage_roles", Audit: AuditRequired, Cache: CacheOff, Rate: RateInternal, Status: 200, AuditCapability: AuditTransaction, Live: true},
	{ID: "permission.list", Method: "GET", Path: "/api/permissions", Module: "permissions", Summary: "List permissions", Permission: "manage_permissions", Audit: AuditNone, Cache: CacheRead, Rate: RateInternal, Status: 200, AuditCapability: AuditRead},
	{ID: "permission.get", Method: "GET", Path: "/api/permissions/{id}", Module: "permissions", Summary: "Get permission", Permission: "manage_permissions", Audit: AuditNone, Cache: CacheRead, Rate: RateInternal, Status: 200, AuditCapability: AuditRead},
	{ID: "permission.create", Method: "POST", Path: "/api/permissions", Module: "permissions", Summary: "Create permission", Permission: "manage_permissions", Audit: AuditRequired, Cache: CacheOff, Rate: RateInternal, Status: 201, AuditCapability: AuditTransaction, Live: true},
	{ID: "permission.update", Method: "PATCH", Path: "/api/permissions/{id}", Module: "permissions", Summary: "Update permission", Permission: "manage_permissions", Audit: AuditRequired, Cache: CacheOff, Rate: RateInternal, Status: 200, AuditCapability: AuditTransaction, Live: true},
	{ID: "permission.delete", Method: "DELETE", Path: "/api/permissions/{id}", Module: "permissions", Summary: "Delete permission", Permission: "manage_permissions", Audit: AuditRequired, Cache: CacheOff, Rate: RateInternal, Status: 204, AuditCapability: AuditTransaction, Live: true},
	// @feature:rbac:end
	// @feature:uploads:start
	{ID: "upload.create", Method: "POST", Path: "/api/upload", Module: "upload", Summary: "Upload file", Permission: "manage_uploads", Audit: AuditRequired, Cache: CacheOff, Rate: RateInternal, Status: 201, AuditCapability: AuditTransaction},
	{ID: "upload.get", Method: "GET", Path: "/api/upload/{id}", Module: "upload", Summary: "Get file metadata", Permission: "manage_uploads", Audit: AuditNone, Cache: CacheOff, Rate: RateInternal, Status: 200, AuditCapability: AuditRead},
	// @feature:uploads:end
	// @feature:notifications:start
	{ID: "notification.create", Method: "POST", Path: "/api/notifications", Module: "notifications", Summary: "Create notification", Permission: "manage_notifications", Audit: AuditRequired, Cache: CacheOff, Rate: RateInternal, Status: 201, AuditCapability: AuditTransaction},
	{ID: "notification.list", Method: "GET", Path: "/api/notifications", Module: "notifications", Summary: "List own notifications", Audit: AuditNone, Cache: CacheOff, Rate: RateInternal, Status: 200, AuditCapability: AuditRead},
	{ID: "notification.read", Method: "PATCH", Path: "/api/notifications/{id}/read", Module: "notifications", Summary: "Mark own notification read", Audit: AuditRequired, Cache: CacheOff, Rate: RateInternal, Status: 200, AuditCapability: AuditTransaction},
	{ID: "notification.stream", Method: "GET", Path: "/api/notifications/stream", Module: "notifications", Summary: "Stream own notifications", Audit: AuditNone, Cache: CacheOff, Rate: RateInternal, Status: 200, AuditCapability: AuditUnsupported},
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
