package db

import (
	// @feature:auth || rbac || audit || uploads || notifications || email-worker:start
	"context"
	// @feature:auth || rbac || audit || uploads || notifications || email-worker:end
	// @feature:email-worker:start
	"database/sql"
	// @feature:email-worker:end
	mysqlsqlc "github.com/RidhuanDEV/golang-backend/internal/db/mysql/sqlc"
	"github.com/RidhuanDEV/golang-backend/internal/db/sqlc"
	// @feature:auth || rbac || uploads:start
	"github.com/google/uuid"
	// @feature:auth || rbac || uploads:end
)

// @feature:email-worker:start
func (m *mysqlQueries) EmailBacklogCount(ctx context.Context) (int64, error) {
	return m.q.EmailBacklogCount(ctx)
}
func (m *mysqlQueries) EmailBacklogOldest(ctx context.Context) (sql.NullTime, error) {
	return m.q.EmailBacklogOldest(ctx)
}

// @feature:email-worker:end

type mysqlQueries struct{ q *mysqlsqlc.Queries }

var _ sqlc.Querier = (*mysqlQueries)(nil)

// @feature:rbac:start
func (m *mysqlQueries) CreateRole(ctx context.Context, name string) (sqlc.Role, error) {
	id := uuid.NewString()
	if err := m.q.CreateRole(ctx, mysqlsqlc.CreateRoleParams{ID: id, Name: name}); err != nil {
		return sqlc.Role{}, err
	}
	return m.FindRole(ctx, id)
}
func (m *mysqlQueries) CreatePermission(ctx context.Context, name string) (sqlc.Permission, error) {
	id := uuid.NewString()
	if err := m.q.CreatePermission(ctx, mysqlsqlc.CreatePermissionParams{ID: id, Name: name}); err != nil {
		return sqlc.Permission{}, err
	}
	return m.FindPermission(ctx, id)
}

// @feature:rbac:end

// @feature:auth:start
func (m *mysqlQueries) CreateUser(ctx context.Context, arg sqlc.CreateUserParams) (sqlc.User, error) {
	id := uuid.NewString()
	params := mysqlsqlc.CreateUserParams{ID: id, Email: arg.Lower, Password: arg.Password}
	// @feature:rbac:start
	params.RoleID = arg.RoleID
	// @feature:rbac:end
	if err := m.q.CreateUser(ctx, params); err != nil {
		return sqlc.User{}, err
	}
	return m.FindUser(ctx, id)
}

// @feature:auth:end

// @feature:uploads:start
func (m *mysqlQueries) CreateFile(ctx context.Context, arg sqlc.CreateFileParams) (sqlc.StoredFile, error) {
	id := uuid.NewString()
	if err := m.q.CreateFile(ctx, mysqlsqlc.CreateFileParams{ID: id, Storage: arg.Storage, ObjectKey: arg.ObjectKey, OriginalName: arg.OriginalName, MimeType: arg.MimeType, Size: arg.Size, UploaderID: arg.UploaderID}); err != nil {
		return sqlc.StoredFile{}, err
	}
	return m.FindFile(ctx, id)
}

// @feature:uploads:end

// @feature:rbac:start
func (m *mysqlQueries) UpdateRole(ctx context.Context, arg sqlc.UpdateRoleParams) (sqlc.Role, error) {
	if err := m.q.UpdateRole(ctx, mysqlsqlc.UpdateRoleParams{ID: arg.ID, Name: arg.Name}); err != nil {
		return sqlc.Role{}, err
	}
	return m.FindRole(ctx, arg.ID)
}
func (m *mysqlQueries) UpdatePermission(ctx context.Context, arg sqlc.UpdatePermissionParams) (sqlc.Permission, error) {
	if err := m.q.UpdatePermission(ctx, mysqlsqlc.UpdatePermissionParams{ID: arg.ID, Name: arg.Name}); err != nil {
		return sqlc.Permission{}, err
	}
	return m.FindPermission(ctx, arg.ID)
}

// @feature:rbac:end

// @feature:auth:start
func (m *mysqlQueries) UpdateUser(ctx context.Context, arg sqlc.UpdateUserParams) (sqlc.User, error) {
	params := mysqlsqlc.UpdateUserParams{ID: arg.ID, Email: arg.Email}
	// @feature:rbac:start
	if arg.RoleID != nil {
		params.RoleID.String = *arg.RoleID
		params.RoleID.Valid = true
	}
	// @feature:rbac:end
	if err := m.q.UpdateUser(ctx, params); err != nil {
		return sqlc.User{}, err
	}
	return m.FindUser(ctx, arg.ID)
}
func (m *mysqlQueries) CountUsers(ctx context.Context, search string) (int64, error) {
	return m.q.CountUsers(ctx, mysqlsqlc.CountUsersParams{Search: search})
}
func (m *mysqlQueries) SeedUser(ctx context.Context, arg sqlc.SeedUserParams) error {
	params := mysqlsqlc.SeedUserParams{Email: arg.Lower, Password: arg.Password}
	// @feature:rbac:start
	params.Name = arg.Name
	// @feature:rbac:end
	return m.q.SeedUser(ctx, params)
}
func (m *mysqlQueries) ListUsers(ctx context.Context, arg sqlc.ListUsersParams) ([]sqlc.User, error) {
	var key int64 = 2
	switch arg.SortBy {
	case "email":
		key = 1
	case "updatedAt":
		key = 3
	}
	var descending int64
	if arg.Direction == "desc" {
		descending = 1
	}
	rows, err := m.q.ListUsers(ctx, mysqlsqlc.ListUsersParams{Search: arg.Search, SortKey: key, Descending: descending, Limit: arg.PageLimit, Offset: arg.PageOffset})
	result := make([]sqlc.User, 0, len(rows))
	for _, row := range rows {
		result = append(result, sqlc.User(row))
	}
	return result, err
}

// @feature:auth:end

// @feature:notifications:start
func (m *mysqlQueries) ListOwnNotifications(ctx context.Context, arg sqlc.ListOwnNotificationsParams) ([]sqlc.Notification, error) {
	var unread int64
	if arg.Unread {
		unread = 1
	}
	rows, err := m.q.ListOwnNotifications(ctx, mysqlsqlc.ListOwnNotificationsParams{RecipientID: arg.RecipientID, Unread: unread})
	result := make([]sqlc.Notification, 0, len(rows))
	for _, row := range rows {
		result = append(result, sqlc.Notification(row))
	}
	return result, err
}

// @feature:notifications:end

// @feature:rbac:start
func (m *mysqlQueries) AssignRolePermission(ctx context.Context, arg sqlc.AssignRolePermissionParams) error {
	return m.q.AssignRolePermission(ctx, mysqlsqlc.AssignRolePermissionParams{RoleID: arg.RoleID, PermissionID: arg.PermissionID})
}

func (m *mysqlQueries) ClearRolePermissions(ctx context.Context, roleID string) error {
	return m.q.ClearRolePermissions(ctx, roleID)
}

// @feature:rbac:end

// @feature:auth:start
func (m *mysqlQueries) CreateAuthRefreshToken(ctx context.Context, arg sqlc.CreateAuthRefreshTokenParams) error {
	return m.q.CreateAuthRefreshToken(ctx, mysqlsqlc.CreateAuthRefreshTokenParams{FamilyID: arg.FamilyID, UserID: arg.UserID, TokenHash: arg.TokenHash, ExpiresAt: arg.ExpiresAt})
}

// @feature:auth:end

// @feature:notifications:start
func (m *mysqlQueries) CreateNotification(ctx context.Context, arg sqlc.CreateNotificationParams) error {
	return m.q.CreateNotification(ctx, mysqlsqlc.CreateNotificationParams{ID: arg.ID, RecipientID: arg.RecipientID, ActorID: arg.ActorID, Title: arg.Title, Body: arg.Body, EmailStatus: arg.EmailStatus, Sequence: arg.Sequence})
}

// @feature:notifications:end

// @feature:auth:start
func (m *mysqlQueries) DeleteExpiredAuthRefreshTokens(ctx context.Context, userID string) error {
	return m.q.DeleteExpiredAuthRefreshTokens(ctx, userID)
}

// @feature:auth:end

// @feature:rbac:start
func (m *mysqlQueries) DeletePermission(ctx context.Context, id string) error {
	return m.q.DeletePermission(ctx, id)
}

func (m *mysqlQueries) DeleteRole(ctx context.Context, id string) error {
	return m.q.DeleteRole(ctx, id)
}

// @feature:rbac:end

// @feature:uploads:start
func (m *mysqlQueries) FileReferenced(ctx context.Context, arg sqlc.FileReferencedParams) (bool, error) {
	return m.q.FileReferenced(ctx, mysqlsqlc.FileReferencedParams{ObjectKey: arg.ObjectKey, Storage: arg.Storage})
}

// @feature:uploads:end

// @feature:auth:start
func (m *mysqlQueries) FindActiveUserByEmail(ctx context.Context, email string) (sqlc.User, error) {
	row, err := m.q.FindActiveUserByEmail(ctx, email)
	return sqlc.User(row), err
}

func (m *mysqlQueries) FindActiveUserByID(ctx context.Context, id string) (sqlc.User, error) {
	row, err := m.q.FindActiveUserByID(ctx, id)
	return sqlc.User(row), err
}

func (m *mysqlQueries) FindAuthRefreshTokenByHash(ctx context.Context, tokenHash []byte) (sqlc.AuthRefreshToken, error) {
	row, err := m.q.FindAuthRefreshTokenByHash(ctx, tokenHash)
	return sqlc.AuthRefreshToken(row), err
}

// @feature:auth:end

// @feature:uploads:start
func (m *mysqlQueries) FindFile(ctx context.Context, id string) (sqlc.StoredFile, error) {
	row, err := m.q.FindFile(ctx, id)
	return sqlc.StoredFile(row), err
}

// @feature:uploads:end

// @feature:notifications:start
func (m *mysqlQueries) FindNotification(ctx context.Context, id string) (sqlc.Notification, error) {
	row, err := m.q.FindNotification(ctx, id)
	return sqlc.Notification(row), err
}

// @feature:notifications:end

// @feature:rbac:start
func (m *mysqlQueries) FindPermission(ctx context.Context, id string) (sqlc.Permission, error) {
	row, err := m.q.FindPermission(ctx, id)
	return sqlc.Permission(row), err
}

func (m *mysqlQueries) FindRole(ctx context.Context, id string) (sqlc.Role, error) {
	row, err := m.q.FindRole(ctx, id)
	return sqlc.Role(row), err
}

func (m *mysqlQueries) FindRoleByName(ctx context.Context, name string) (sqlc.Role, error) {
	row, err := m.q.FindRoleByName(ctx, name)
	return sqlc.Role(row), err
}

// @feature:rbac:end

// @feature:auth:start
func (m *mysqlQueries) FindUser(ctx context.Context, id string) (sqlc.User, error) {
	row, err := m.q.FindUser(ctx, id)
	return sqlc.User(row), err
}

// @feature:auth:end

// @feature:audit:start
func (m *mysqlQueries) InsertAudit(ctx context.Context, arg sqlc.InsertAuditParams) error {
	return m.q.InsertAudit(ctx, mysqlsqlc.InsertAuditParams{Behavior: arg.Behavior, Module: arg.Module, EntityID: arg.EntityID, UserID: arg.UserID, ActorIDSnapshot: arg.ActorIDSnapshot, Before: arg.Before, After: arg.After, RequestID: arg.RequestID, EndpointID: arg.EndpointID})
}

// @feature:audit:end

// @feature:rbac:start
func (m *mysqlQueries) ListPermissions(ctx context.Context) ([]sqlc.Permission, error) {
	rows, err := m.q.ListPermissions(ctx)
	result := make([]sqlc.Permission, 0, len(rows))
	for _, row := range rows {
		result = append(result, sqlc.Permission(row))
	}
	return result, err
}

func (m *mysqlQueries) ListRolePermissionIDs(ctx context.Context, roleID string) ([]string, error) {
	return m.q.ListRolePermissionIDs(ctx, roleID)
}

func (m *mysqlQueries) ListRolePermissions(ctx context.Context, roleID string) ([]sqlc.ListRolePermissionsRow, error) {
	rows, err := m.q.ListRolePermissions(ctx, roleID)
	result := make([]sqlc.ListRolePermissionsRow, 0, len(rows))
	for _, row := range rows {
		result = append(result, sqlc.ListRolePermissionsRow(row))
	}
	return result, err
}

func (m *mysqlQueries) ListRoles(ctx context.Context) ([]sqlc.Role, error) {
	rows, err := m.q.ListRoles(ctx)
	result := make([]sqlc.Role, 0, len(rows))
	for _, row := range rows {
		result = append(result, sqlc.Role(row))
	}
	return result, err
}

// @feature:rbac:end

// @feature:notifications:start
func (m *mysqlQueries) LockOwnNotification(ctx context.Context, arg sqlc.LockOwnNotificationParams) (sqlc.Notification, error) {
	row, err := m.q.LockOwnNotification(ctx, mysqlsqlc.LockOwnNotificationParams{ID: arg.ID, RecipientID: arg.RecipientID})
	return sqlc.Notification(row), err
}

// @feature:notifications:end

// @feature:rbac:start
func (m *mysqlQueries) LockPermission(ctx context.Context, id string) (sqlc.Permission, error) {
	row, err := m.q.LockPermission(ctx, id)
	return sqlc.Permission(row), err
}

func (m *mysqlQueries) LockRole(ctx context.Context, id string) (sqlc.Role, error) {
	row, err := m.q.LockRole(ctx, id)
	return sqlc.Role(row), err
}

// @feature:rbac:end

// @feature:auth:start
func (m *mysqlQueries) LockUser(ctx context.Context, id string) (sqlc.User, error) {
	row, err := m.q.LockUser(ctx, id)
	return sqlc.User(row), err
}

// @feature:auth:end

// @feature:notifications:start
func (m *mysqlQueries) ReadNotification(ctx context.Context, id string) error {
	return m.q.ReadNotification(ctx, id)
}

// @feature:notifications:end

// @feature:auth:start
func (m *mysqlQueries) RevokeAuthRefreshFamily(ctx context.Context, familyID string) error {
	return m.q.RevokeAuthRefreshFamily(ctx, familyID)
}

func (m *mysqlQueries) RevokeAuthRefreshToken(ctx context.Context, id string) (int64, error) {
	return m.q.RevokeAuthRefreshToken(ctx, id)
}

// @feature:auth:end

// @feature:rbac:start
func (m *mysqlQueries) SeedAdminPermissions(ctx context.Context) error {
	return m.q.SeedAdminPermissions(ctx)
}

func (m *mysqlQueries) SeedPermission(ctx context.Context, name string) error {
	return m.q.SeedPermission(ctx, name)
}

func (m *mysqlQueries) SeedRole(ctx context.Context, name string) error {
	return m.q.SeedRole(ctx, name)
}

// @feature:rbac:end

// @feature:notifications:start
func (m *mysqlQueries) SetNotificationEmailStatus(ctx context.Context, arg sqlc.SetNotificationEmailStatusParams) error {
	return m.q.SetNotificationEmailStatus(ctx, mysqlsqlc.SetNotificationEmailStatusParams{EmailStatus: arg.EmailStatus, ID: arg.ID})
}

// @feature:notifications:end

// @feature:auth:start
func (m *mysqlQueries) SoftDeleteUser(ctx context.Context, id string) error {
	return m.q.SoftDeleteUser(ctx, id)
}

// @feature:auth:end

// @feature:rbac:start
func (m *mysqlQueries) UserHasPermission(ctx context.Context, arg sqlc.UserHasPermissionParams) (bool, error) {
	return m.q.UserHasPermission(ctx, mysqlsqlc.UserHasPermissionParams{ID: arg.ID, Name: arg.Name})
}

// @feature:rbac:end

// @feature:auth:start
func (m *mysqlQueries) RevokeUserRefreshFamilies(ctx context.Context, userID string) error {
	return m.q.RevokeUserRefreshFamilies(ctx, userID)
}
func (m *mysqlQueries) RevokeUserAuthRefreshTokens(ctx context.Context, userID string) error {
	return m.q.RevokeUserAuthRefreshTokens(ctx, userID)
}

// @feature:auth:end

// @feature:rbac:start
func (m *mysqlQueries) LockPermissionByName(ctx context.Context, name string) ([]string, error) {
	return m.q.LockPermissionByName(ctx, name)
}

func (m *mysqlQueries) CountActivePermissionHolders(ctx context.Context, name string) (int64, error) {
	return m.q.CountActivePermissionHolders(ctx, name)
}

func (m *mysqlQueries) ListRoleIDsWithPermissionName(ctx context.Context, name string) ([]string, error) {
	return m.q.ListRoleIDsWithPermissionName(ctx, name)
}

// @feature:rbac:end

// @feature:email-worker:start
func (m *mysqlQueries) ClaimEmail(ctx context.Context, arg sqlc.ClaimEmailParams) error {
	return m.q.ClaimEmail(ctx, mysqlsqlc.ClaimEmailParams{LeaseID: arg.LeaseID, LeaseUntil: arg.LeaseUntil, ID: arg.ID})
}

func (m *mysqlQueries) ClaimableEmail(ctx context.Context, now sql.NullTime) (sqlc.EmailJob, error) {
	row, err := m.q.ClaimableEmail(ctx, mysqlsqlc.ClaimableEmailParams{Now: now})
	return sqlc.EmailJob(row), err
}

// @feature:email-worker:end

// @feature:audit:start
func (m *mysqlQueries) CleanupAudit(ctx context.Context, arg sqlc.CleanupAuditParams) ([]string, error) {
	rows, err := m.q.CleanupAudit(ctx, mysqlsqlc.CleanupAuditParams{Cutoff: arg.Cutoff, Limit: arg.BatchSize})
	result := make([]string, 0, len(rows))
	for _, row := range rows {
		result = append(result, string(row))
	}
	return result, err
}

// @feature:audit:end

// @feature:email-worker:start
func (m *mysqlQueries) CleanupEmail(ctx context.Context, arg sqlc.CleanupEmailParams) ([]string, error) {
	rows, err := m.q.CleanupEmail(ctx, mysqlsqlc.CleanupEmailParams{Cutoff: arg.Cutoff, Limit: arg.BatchSize})
	result := make([]string, 0, len(rows))
	for _, row := range rows {
		result = append(result, string(row))
	}
	return result, err
}

// @feature:email-worker:end

// @feature:auth:start
func (m *mysqlQueries) CleanupFamilies(ctx context.Context, arg sqlc.CleanupFamiliesParams) ([]string, error) {
	rows, err := m.q.CleanupFamilies(ctx, mysqlsqlc.CleanupFamiliesParams{Cutoff: arg.Cutoff, Limit: arg.BatchSize})
	result := make([]string, 0, len(rows))
	for _, row := range rows {
		result = append(result, string(row))
	}
	return result, err
}

// @feature:auth:end

// @feature:email-worker:start
func (m *mysqlQueries) CompleteEmail(ctx context.Context, arg sqlc.CompleteEmailParams) error {
	return m.q.CompleteEmail(ctx, mysqlsqlc.CompleteEmailParams{Status: arg.Status, AvailableAt: arg.AvailableAt, CompletedAt: arg.CompletedAt, ID: arg.ID})
}

// @feature:email-worker:end

// @feature:auth:start
func (m *mysqlQueries) CreateRefreshFamily(ctx context.Context, arg sqlc.CreateRefreshFamilyParams) error {
	return m.q.CreateRefreshFamily(ctx, mysqlsqlc.CreateRefreshFamilyParams{ID: arg.ID, UserID: arg.UserID, ExpiresAt: arg.ExpiresAt})
}

// @feature:auth:end

// @feature:audit:start
func (m *mysqlQueries) DeleteAudit(ctx context.Context, id string) error {
	return m.q.DeleteAudit(ctx, id)
}

// @feature:audit:end

// @feature:email-worker:start
func (m *mysqlQueries) DeleteEmail(ctx context.Context, id string) error {
	return m.q.DeleteEmail(ctx, id)
}

// @feature:email-worker:end

// @feature:auth:start
func (m *mysqlQueries) DeleteFamily(ctx context.Context, id string) error {
	return m.q.DeleteFamily(ctx, id)
}

// @feature:auth:end

// @feature:email-worker:start
func (m *mysqlQueries) EnqueueEmail(ctx context.Context, arg sqlc.EnqueueEmailParams) error {
	return m.q.EnqueueEmail(ctx, mysqlsqlc.EnqueueEmailParams{ID: arg.ID, NotificationID: arg.NotificationID, Recipient: arg.Recipient, Title: arg.Title, Body: arg.Body})
}

// @feature:email-worker:end

// @feature:notifications:start
func (m *mysqlQueries) EnsureNotificationCounter(ctx context.Context, recipientID string) error {
	return m.q.EnsureNotificationCounter(ctx, recipientID)
}

func (m *mysqlQueries) IncrementNotificationCounter(ctx context.Context, recipientID string) error {
	return m.q.IncrementNotificationCounter(ctx, recipientID)
}

// @feature:notifications:end

// @feature:email-worker:start
func (m *mysqlQueries) LockEmail(ctx context.Context, id string) (sqlc.EmailJob, error) {
	row, err := m.q.LockEmail(ctx, id)
	return sqlc.EmailJob(row), err
}

// @feature:email-worker:end

// @feature:auth:start
func (m *mysqlQueries) LockRefreshFamily(ctx context.Context, id string) (sqlc.RefreshFamily, error) {
	row, err := m.q.LockRefreshFamily(ctx, id)
	return sqlc.RefreshFamily(row), err
}

func (m *mysqlQueries) LookupAuthRefreshToken(ctx context.Context, tokenHash []byte) (sqlc.AuthRefreshToken, error) {
	row, err := m.q.LookupAuthRefreshToken(ctx, tokenHash)
	return sqlc.AuthRefreshToken(row), err
}

// @feature:auth:end

// @feature:notifications:start
func (m *mysqlQueries) NotificationBacklog(ctx context.Context, arg sqlc.NotificationBacklogParams) ([]sqlc.Notification, error) {
	var hasCursor int64
	if arg.HasCursor {
		hasCursor = 1
	}
	var unreadOnly int64
	if arg.UnreadOnly {
		unreadOnly = 1
	}
	rows, err := m.q.NotificationBacklog(ctx, mysqlsqlc.NotificationBacklogParams{RecipientID: arg.RecipientID, HasCursor: hasCursor, Sequence: arg.Sequence, UnreadOnly: unreadOnly})
	result := make([]sqlc.Notification, 0, len(rows))
	for _, row := range rows {
		result = append(result, sqlc.Notification(row))
	}
	return result, err
}

func (m *mysqlQueries) NotificationCursor(ctx context.Context, arg sqlc.NotificationCursorParams) (int64, error) {
	return m.q.NotificationCursor(ctx, mysqlsqlc.NotificationCursorParams{ID: arg.ID, RecipientID: arg.RecipientID})
}

func (m *mysqlQueries) NotificationPage(ctx context.Context, arg sqlc.NotificationPageParams) ([]sqlc.Notification, error) {
	var hasCursor int64
	if arg.HasCursor {
		hasCursor = 1
	}
	rows, err := m.q.NotificationPage(ctx, mysqlsqlc.NotificationPageParams{RecipientID: arg.RecipientID, HasCursor: hasCursor, Sequence: arg.Sequence})
	result := make([]sqlc.Notification, 0, len(rows))
	for _, row := range rows {
		result = append(result, sqlc.Notification(row))
	}
	return result, err
}

func (m *mysqlQueries) NotificationSequence(ctx context.Context, recipientID string) (int64, error) {
	return m.q.NotificationSequence(ctx, recipientID)
}

// @feature:notifications:end

// @feature:email-worker:start
func (m *mysqlQueries) RenewEmail(ctx context.Context, arg sqlc.RenewEmailParams) (int64, error) {
	return m.q.RenewEmail(ctx, mysqlsqlc.RenewEmailParams{LeaseUntil: arg.LeaseUntil, ID: arg.ID, LeaseID: arg.LeaseID})
}

// @feature:email-worker:end

// @feature:auth:start
func (m *mysqlQueries) RevokeRefreshFamilyRecord(ctx context.Context, id string) error {
	return m.q.RevokeRefreshFamilyRecord(ctx, id)
}

// @feature:auth:end
