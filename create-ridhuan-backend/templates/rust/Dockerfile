FROM rust:1.100.1-bookworm@sha256:e8e9a26557403bec5a37ba8b0c3f57ec0992f984ade7dee820071ab418a86b85 AS builder
WORKDIR /build
COPY Cargo.toml Cargo.lock build.rs ./
COPY src ./src
COPY docs/openapi.json ./docs/openapi.json
COPY migrations ./migrations
RUN cargo build --locked --release

FROM debian:12-slim@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e
COPY --from=builder /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
COPY --from=builder /build/target/release/modular-rust /usr/local/bin/backend
RUN mkdir -p /var/lib/backend/uploads && chown 10001:10001 /var/lib/backend/uploads
USER 10001:10001
EXPOSE 8080
ENTRYPOINT ["/usr/local/bin/backend"]
