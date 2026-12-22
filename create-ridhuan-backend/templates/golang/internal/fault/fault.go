package fault

import (
	"context"
	"database/sql"
	"database/sql/driver"
	"errors"
	"fmt"
	"github.com/go-sql-driver/mysql"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"
	"io"
	"net"
	"regexp"
	"strings"
	"unicode/utf8"
)

type Kind string

const (
	Invalid      Kind = "invalid"
	Missing      Kind = "missing"
	Duplicate    Kind = "duplicate"
	Unauthorized Kind = "unauthorized"
	Forbidden    Kind = "forbidden"
	Internal     Kind = "internal"
	TooLarge     Kind = "too_large"
	Unavailable  Kind = "unavailable"
)

type Error struct {
	Kind    Kind
	Message string
	Cause   error
}

func (e *Error) Error() string            { return e.Message }
func (e *Error) Unwrap() error            { return e.Cause }
func New(kind Kind, message string) error { return &Error{Kind: kind, Message: message} }

// Unreachable reports whether err means the database is down, overloaded or too slow.
// Retrying later can help, so callers answer 503 instead of 500.
func Unreachable(err error) bool {
	if errors.Is(err, context.Canceled) {
		return false
	}
	var pg *pgconn.PgError
	if errors.As(err, &pg) {
		return strings.HasPrefix(pg.Code, "08") || strings.HasPrefix(pg.Code, "57P") || pg.Code == "53300"
	}
	var my *mysql.MySQLError
	if errors.As(err, &my) {
		return my.Number == 1040 || my.Number == 1053
	}
	var connect *pgconn.ConnectError
	var network net.Error
	// SafeToRetry also covers a pooled connection that turned out to be closed.
	return errors.As(err, &connect) || errors.As(err, &network) || pgconn.SafeToRetry(err) ||
		errors.Is(err, driver.ErrBadConn) || errors.Is(err, mysql.ErrInvalidConn) ||
		errors.Is(err, io.EOF) || errors.Is(err, io.ErrUnexpectedEOF)
}
func DB(err error) error {
	if err == nil {
		return nil
	}
	var known *Error
	if errors.As(err, &known) {
		return err
	}
	if errors.Is(err, sql.ErrNoRows) {
		return New(Missing, "Not found")
	}
	var my *mysql.MySQLError
	if errors.As(err, &my) {
		switch my.Number {
		case 1062:
			return New(Duplicate, "Record already exists")
		case 1451, 1452:
			return New(Invalid, "Referenced record does not exist or is in use")
		case 1205, 1213:
			return New(Duplicate, "Concurrent change; retry the request")
		}
	}
	var pg *pgconn.PgError
	if errors.As(err, &pg) {
		switch pg.Code {
		case "23505":
			return New(Duplicate, "Record already exists")
		case "23503", "23001":
			return New(Invalid, "Referenced record does not exist or is in use")
		case "40001", "40P01":
			return New(Duplicate, "Concurrent change; retry the request")
		}
	}
	if Unreachable(err) {
		return &Error{Kind: Unavailable, Message: "Service unavailable", Cause: err}
	}
	return &Error{Kind: Internal, Message: "Internal server error", Cause: err}
}
func UUID(value string) error {
	if _, err := uuid.Parse(value); err != nil {
		return New(Invalid, "Invalid UUID")
	}
	return nil
}

var emailRE = regexp.MustCompile(`^[^\s@]+@[^\s@]+\.[^\s@]+$`)

func Email(value string) error {
	if !emailRE.MatchString(value) || len(value) > 255 {
		return New(Invalid, "Invalid email address")
	}
	return nil
}
func Name(value string, max int) error {
	if strings.TrimSpace(value) == "" || utf8.RuneCountInString(value) > max {
		return New(Invalid, fmt.Sprintf("name must contain 1-%d characters", max))
	}
	return nil
}
