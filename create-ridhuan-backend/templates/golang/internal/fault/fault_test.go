package fault

import (
	"context"
	"database/sql/driver"
	"errors"
	"fmt"
	"github.com/go-sql-driver/mysql"
	"github.com/jackc/pgx/v5/pgconn"
	"net"
	"testing"
)

type closedConnection struct{}

func (closedConnection) Error() string     { return "conn closed" }
func (closedConnection) SafeToRetry() bool { return true }

func TestDatabaseOutageClassification(t *testing.T) {
	for _, err := range []error{
		&pgconn.PgError{Code: "57P01"}, &pgconn.PgError{Code: "08006"}, &pgconn.PgError{Code: "53300"},
		&mysql.MySQLError{Number: 1040}, mysql.ErrInvalidConn, driver.ErrBadConn,
		&net.OpError{Op: "dial", Err: errors.New("refused")}, context.DeadlineExceeded, closedConnection{},
	} {
		var mapped *Error
		if !errors.As(DB(fmt.Errorf("query: %w", err)), &mapped) || mapped.Kind != Unavailable {
			t.Errorf("%v must be unavailable", err)
		}
	}
	for _, err := range []error{&pgconn.PgError{Code: "42P01"}, &mysql.MySQLError{Number: 1064}, context.Canceled, errors.New("bug")} {
		var mapped *Error
		if !errors.As(DB(err), &mapped) || mapped.Kind != Internal {
			t.Errorf("%v must stay internal", err)
		}
	}
}

func TestPostgresConstraintClassification(t *testing.T) {
	for _, code := range []string{"23503", "23001"} {
		var mapped *Error
		if !errors.As(DB(&pgconn.PgError{Code: code}), &mapped) || mapped.Kind != Invalid {
			t.Fatal("wrong constraint mapping", code)
		}
	}
	original := New(Forbidden, "denied")
	if DB(original) != original {
		t.Fatal("domain error overwritten")
	}
}
