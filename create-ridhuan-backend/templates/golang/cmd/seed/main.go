package main

import (
	"context"
	"github.com/RidhuanDEV/golang-backend/internal/config"
	"log"
	"os"
	"strings"
	"time"

	"github.com/RidhuanDEV/golang-backend/internal/db"
	"github.com/RidhuanDEV/golang-backend/internal/db/sqlc"
	"golang.org/x/crypto/bcrypt"
)

func main() {
	if err := config.LoadEnvironment(".env"); err != nil {
		log.Fatal(err)
	}
	url := os.Getenv("DATABASE_URL")
	if url == "" {
		log.Fatal("DATABASE_URL is required")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	pool, err := db.ConnectProvider(ctx, os.Getenv("DB_PROVIDER"), url)
	if err != nil {
		log.Fatal(err)
	}
	defer pool.Close()
	q := pool.Queries()
	// @feature:rbac:start
	for _, name := range []string{"admin", "user"} {
		if err = q.SeedRole(ctx, name); err != nil {
			log.Fatal(err)
		}
	}
	for _, name := range []string{
		"manage_users",
		"manage_roles",
		"manage_permissions",
		// @feature:uploads:start
		"manage_uploads",
		// @feature:uploads:end
		// @feature:notifications:start
		"manage_notifications",
		// @feature:notifications:end
	} {
		if err = q.SeedPermission(ctx, name); err != nil {
			log.Fatal(err)
		}
	}
	err = q.SeedAdminPermissions(ctx)
	if err != nil {
		log.Fatal(err)
	}
	// @feature:rbac:end
	for _, entry := range []struct{ email, password, role string }{{os.Getenv("ADMIN_EMAIL"), os.Getenv("ADMIN_PASSWORD"), "admin"}, {os.Getenv("USER_EMAIL"), os.Getenv("USER_PASSWORD"), "user"}} {
		if entry.email == "" || entry.password == "" {
			continue
		}
		if len(entry.password) < 6 {
			log.Fatal("bootstrap password must contain at least six characters")
		}
		// Template placeholders are public; never let them become a production login.
		if os.Getenv("NODE_ENV") == "production" && (len(entry.password) < 12 || strings.Contains(strings.ToLower(entry.password), "replace")) {
			log.Fatal("bootstrap passwords must be generated values of at least 12 characters in production")
		}
		hash, err := bcrypt.GenerateFromPassword([]byte(entry.password), 12)
		if err != nil {
			log.Fatal(err)
		}
		params := sqlc.SeedUserParams{Lower: strings.TrimSpace(entry.email), Password: string(hash)}
		// @feature:rbac:start
		params.Name = entry.role
		// @feature:rbac:end
		err = q.SeedUser(ctx, params)
		if err != nil {
			log.Fatal(err)
		}
	}
	log.Println("seed completed")
}
