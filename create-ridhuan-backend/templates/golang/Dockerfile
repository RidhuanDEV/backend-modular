FROM golang:1.27.5-alpine@sha256:373193bcdbf03ded14f4fce730caddd5fd877bebf719d7829c50a75589e45c8d AS build
ENV GOMAXPROCS=2 GOMEMLIMIT=512MiB
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN --mount=type=cache,id=modular-go-app-build,target=/root/.cache/go-build \
    CGO_ENABLED=0 go build -p 1 -trimpath -o /out/api ./cmd/api && \
    CGO_ENABLED=0 go build -p 1 -trimpath -o /out/migrate ./cmd/migrate
# @feature:auth:start
RUN --mount=type=cache,id=modular-go-app-build,target=/root/.cache/go-build \
    CGO_ENABLED=0 go build -p 1 -trimpath -o /out/seed ./cmd/seed
# @feature:auth:end
# @feature:email-worker:start
RUN --mount=type=cache,id=modular-go-app-build,target=/root/.cache/go-build \
    CGO_ENABLED=0 go build -p 1 -trimpath -o /out/worker ./cmd/worker
# @feature:email-worker:end
# @feature:uploads:start
RUN --mount=type=cache,id=modular-go-app-build,target=/root/.cache/go-build \
    CGO_ENABLED=0 go build -p 1 -trimpath -o /out/cleanup-uploads ./cmd/cleanup-uploads
# @feature:uploads:end

FROM alpine:3.22
RUN apk add --no-cache ca-certificates tzdata && addgroup -S app && adduser -S -G app app
WORKDIR /app
COPY --from=build /out/ /usr/local/bin/
# @feature:uploads:start
RUN mkdir /app/uploads && chown app:app /app/uploads
# @feature:uploads:end
USER app
EXPOSE 8080
ENTRYPOINT ["api"]
