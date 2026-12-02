.PHONY: run migrate seed worker cleanup test verify sqlc

run:
	go run ./cmd/api

migrate:
	go run ./cmd/migrate

# @feature:auth:start
seed:
	go run ./cmd/seed

# @feature:auth:end
# @feature:email-worker:start
worker:
	go run ./cmd/worker

# @feature:email-worker:end
# @feature:uploads:start
cleanup:
	go run ./cmd/cleanup-uploads --dry-run

# @feature:uploads:end
test:
	go test ./...

sqlc:
	go run github.com/sqlc-dev/sqlc/cmd/sqlc@v1.31.1 generate
# @feature:otel:start
	go run ./cmd/generate-db-instrumentation
# @feature:otel:end

verify:
	test -z "$$(gofmt -l $$(find cmd internal -name '*.go'))"
	go vet ./...
	go test ./...

.PHONY: format format-check
format:
	gofmt -w cmd internal

format-check:
	test -z "$$(gofmt -l cmd internal)"
