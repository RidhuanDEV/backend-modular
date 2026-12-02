package permission

import (
	"context"
	// @feature:audit:start
	"github.com/RidhuanDEV/golang-backend/internal/audit"
	// @feature:audit:end
	"github.com/RidhuanDEV/golang-backend/internal/db"
	"github.com/RidhuanDEV/golang-backend/internal/db/projection"
	"github.com/RidhuanDEV/golang-backend/internal/db/sqlc"
	"github.com/RidhuanDEV/golang-backend/internal/fault"
	"github.com/RidhuanDEV/golang-backend/internal/model"
	"github.com/RidhuanDEV/golang-backend/internal/role"
	"strings"
)

type Service struct {
	Pool    db.Connection
	Queries sqlc.Querier
	// @feature:audit:start
	Audit *audit.Writer
	// @feature:audit:end
}

func (s *Service) Get(ctx context.Context, id string) (model.Permission, error) {
	if err := fault.UUID(id); err != nil {
		return model.Permission{}, err
	}
	row, err := s.Queries.FindPermission(ctx, id)
	return projection.Permission(row), fault.DB(err)
}
func (s *Service) List(ctx context.Context) ([]model.Permission, error) {
	rows, err := s.Queries.ListPermissions(ctx)
	if err != nil {
		return nil, fault.DB(err)
	}
	out := make([]model.Permission, 0, len(rows))
	for _, r := range rows {
		out = append(out, projection.Permission(r))
	}
	return out, nil
}
func (s *Service) Create(
	ctx context.Context,
	// @feature:audit:start
	p audit.Policy,
	// @feature:audit:end
	actor *model.Actor,
	name string,
) (model.Permission, error) {
	_ = actor
	if err := fault.Name(name, 128); err != nil {
		return model.Permission{}, err
	}
	if err := role.NotSystemName(role.SystemPermissions, "permission", strings.TrimSpace(name)); err != nil {
		return model.Permission{}, err
	}
	run := func(q sqlc.Querier) (model.Permission, error) {
		row, err := q.CreatePermission(ctx, strings.TrimSpace(name))
		if err != nil {
			return model.Permission{}, fault.DB(err)
		}
		if err = role.GrantToPermissionManagers(ctx, q, row.ID); err != nil {
			return model.Permission{}, err
		}
		return projection.Permission(row), nil
	}
	// @feature:audit:start
	if s.Audit != nil {
		return audit.Mutate(ctx, s.Audit, p, actor, "CREATE", func(q sqlc.Querier) (model.Permission, audit.Change, error) {
			out, err := run(q)
			if err != nil {
				return model.Permission{}, audit.Change{}, err
			}
			change, err := audit.Capture(out.ID, (*model.Permission)(nil), &out)
			return out, change, err
		})
	}
	// @feature:audit:end
	var out model.Permission
	if err := s.Pool.Transaction(ctx, func(q sqlc.Querier) error {
		var err error
		out, err = run(q)
		return err
	}); err != nil {
		return model.Permission{}, fault.DB(err)
	}
	return out, nil
}
func (s *Service) Update(
	ctx context.Context,
	// @feature:audit:start
	p audit.Policy,
	// @feature:audit:end
	actor *model.Actor,
	id string,
	name *string,
) (model.Permission, error) {
	if err := fault.UUID(id); err != nil {
		return model.Permission{}, err
	}
	if name != nil {
		if err := fault.Name(*name, 128); err != nil {
			return model.Permission{}, err
		}
	}
	run := func(q sqlc.Querier) (model.Permission, model.Permission, error) {
		old, err := q.LockPermission(ctx, id)
		if err != nil {
			return model.Permission{}, model.Permission{}, fault.DB(err)
		}
		newName := old.Name
		if name != nil {
			newName = strings.TrimSpace(*name)
		}
		if err = role.NotSystemName(role.SystemPermissions, "permission", old.Name); err != nil {
			return model.Permission{}, model.Permission{}, err
		}
		if err = role.NotSystemName(role.SystemPermissions, "permission", newName); err != nil {
			return model.Permission{}, model.Permission{}, err
		}
		if err = role.PermissionsWithinActor(ctx, q, actor, []string{id}); err != nil {
			return model.Permission{}, model.Permission{}, err
		}
		row, err := q.UpdatePermission(ctx, sqlc.UpdatePermissionParams{ID: id, Name: newName})
		if err != nil {
			return model.Permission{}, model.Permission{}, fault.DB(err)
		}
		return projection.Permission(old), projection.Permission(row), nil
	}
	// @feature:audit:start
	if s.Audit != nil {
		return audit.Mutate(ctx, s.Audit, p, actor, "UPDATE", func(q sqlc.Querier) (model.Permission, audit.Change, error) {
			before, out, err := run(q)
			if err != nil {
				return model.Permission{}, audit.Change{}, err
			}
			change, err := audit.Capture(id, &before, &out)
			return out, change, err
		})
	}
	// @feature:audit:end
	var out model.Permission
	if err := s.Pool.Transaction(ctx, func(q sqlc.Querier) error {
		var err error
		_, out, err = run(q)
		return err
	}); err != nil {
		return model.Permission{}, fault.DB(err)
	}
	return out, nil
}
func (s *Service) Delete(
	ctx context.Context,
	// @feature:audit:start
	p audit.Policy,
	// @feature:audit:end
	actor *model.Actor,
	id string,
) error {
	if err := fault.UUID(id); err != nil {
		return err
	}
	run := func(q sqlc.Querier) (model.Permission, error) {
		row, err := q.LockPermission(ctx, id)
		if err != nil {
			return model.Permission{}, fault.DB(err)
		}
		if err = role.NotSystemName(role.SystemPermissions, "permission", row.Name); err != nil {
			return model.Permission{}, err
		}
		if err = role.PermissionsWithinActor(ctx, q, actor, []string{id}); err != nil {
			return model.Permission{}, err
		}
		if err = q.DeletePermission(ctx, id); err != nil {
			return model.Permission{}, fault.DB(err)
		}
		return projection.Permission(row), nil
	}
	// @feature:audit:start
	if s.Audit != nil {
		_, err := audit.Mutate(ctx, s.Audit, p, actor, "DELETE", func(q sqlc.Querier) (struct{}, audit.Change, error) {
			before, err := run(q)
			if err != nil {
				return struct{}{}, audit.Change{}, err
			}
			change, err := audit.Capture(id, &before, (*model.Permission)(nil))
			return struct{}{}, change, err
		})
		return err
	}
	// @feature:audit:end
	return fault.DB(s.Pool.Transaction(ctx, func(q sqlc.Querier) error {
		_, err := run(q)
		return err
	}))
}
