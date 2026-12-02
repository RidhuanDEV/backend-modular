package upload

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
	// @feature:rbac:start
	"github.com/RidhuanDEV/golang-backend/internal/role"
	// @feature:rbac:end
	"github.com/RidhuanDEV/golang-backend/internal/storage"
	"github.com/google/uuid"
	"io"
	"log/slog"
	"strings"
	"time"
)

type Service struct {
	Pool    db.Connection
	Queries sqlc.Querier
	// @feature:audit:start
	Audit *audit.Writer
	// @feature:audit:end
	Storage storage.Storage
	Kind    string
	Log     *slog.Logger
}
type Input struct {
	Source     io.ReaderAt
	Name, MIME string
	Size       int64
}

// Get returns a file to its uploader or a root user; others get 404 so
// existence is not revealed.
func (s *Service) Get(ctx context.Context, actor *model.Actor, id string) (model.StoredFile, error) {
	if err := fault.UUID(id); err != nil {
		return model.StoredFile{}, err
	}
	row, err := s.Queries.FindFile(ctx, id)
	if err != nil {
		return model.StoredFile{}, fault.DB(err)
	}
	if actor == nil {
		return model.StoredFile{}, fault.New(fault.Missing, "Not found")
	}
	if row.UploaderID == nil || *row.UploaderID != actor.ID {
		allowed := false
		// @feature:rbac:start
		root, err := role.IsRootRole(ctx, s.Queries, actor.RoleID)
		if err != nil {
			return model.StoredFile{}, err
		}
		allowed = root
		// @feature:rbac:end
		if !allowed {
			return model.StoredFile{}, fault.New(fault.Missing, "Not found")
		}
	}
	return projection.File(row), nil
}

// cleanName keeps only the final path segment of a client file name and caps
// it to the 255-character column, so a long or path-like name cannot fail the
// insert after the object is already stored.
func cleanName(name string) string {
	name = strings.TrimSpace(name[strings.LastIndexAny(name, `/\`)+1:])
	if name == "" || name == "." || name == ".." {
		return "file"
	}
	if runes := []rune(name); len(runes) > 255 {
		return string(runes[:255])
	}
	return name
}
func (s *Service) Create(
	ctx context.Context,
	// @feature:audit:start
	p audit.Policy,
	// @feature:audit:end
	actor *model.Actor,
	input Input,
) (model.StoredFile, error) {
	if s.Storage == nil {
		return model.StoredFile{}, fault.New(fault.Unavailable, "Upload disabled")
	}
	key := uuid.NewString()
	if err := s.Storage.Put(ctx, key, io.NewSectionReader(input.Source, 0, input.Size)); err != nil {
		s.Log.Error("upload storage write failed", "storage", s.Kind, "error", err)
		return model.StoredFile{}, fault.DB(err)
	}
	run := func(q sqlc.Querier) (model.StoredFile, error) {
		var uploader *string
		if actor != nil {
			value := actor.ID
			uploader = &value
		}
		row, err := q.CreateFile(ctx, sqlc.CreateFileParams{Storage: s.Kind, ObjectKey: key, OriginalName: cleanName(input.Name), MimeType: input.MIME, Size: input.Size, UploaderID: uploader})
		if err != nil {
			return model.StoredFile{}, fault.DB(err)
		}
		return projection.File(row), nil
	}
	var out model.StoredFile
	var err error
	// @feature:audit:start
	if s.Audit != nil {
		out, err = audit.Mutate(ctx, s.Audit, p, actor, "CREATE", func(q sqlc.Querier) (model.StoredFile, audit.Change, error) {
			value, err := run(q)
			if err != nil {
				return model.StoredFile{}, audit.Change{}, err
			}
			change, err := audit.Capture(value.ID, (*model.StoredFile)(nil), &value)
			return value, change, err
		})
	} else {
		// @feature:audit:end
		err = fault.DB(s.Pool.Transaction(ctx, func(q sqlc.Querier) error {
			var txErr error
			out, txErr = run(q)
			return txErr
		}))
		// @feature:audit:start
	}
	// @feature:audit:end
	if err != nil {
		cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
		defer cancel()
		if failure := s.Storage.Delete(cleanup, key); failure != nil {
			s.Log.Warn("upload cleanup failed", "key", key, "storage", s.Kind, "error", failure)
		}
	}
	return out, err
}
func (s *Service) Referenced(ctx context.Context, key string) (bool, error) {
	return s.Queries.FileReferenced(ctx, sqlc.FileReferencedParams{ObjectKey: key, Storage: s.Kind})
}
