# Notification observer · local extraction experiment

The API still owns notifications. This process consumes a copy of an authorized page, records unique observations and sends no email. It cannot claim jobs, change delivery state or write to the application database. A failed comparison has no effect on the API. Keep the native worker as the only sender.

## Start two separate processes

Use Node.js 22.13+ on the host, including when the API uses Compose. Give the observer a dedicated, empty, private directory outside the checkout. Set OBSERVER_INBOX to its absolute path. Grant only the service account access. Use a separate directory and key per application and environment.

Supply OBSERVER_KEY to both processes from a secret manager. Use 32 random bytes encoded as 64 lowercase hex characters. Keep this key separate from application credentials. OBSERVER_PORT defaults to 8787. Only IPv4 loopback is supported. Do not forward this port. The service can run from a copy of observer.mjs alone.

1. Start `node deployment/observer.mjs serve` with just the observer settings. Wait for the listening event.
2. Using the existing authenticated client and a test principal, request GET /api/notifications. Pipe one authorized JSON response to `node deployment/observer.mjs compare` on standard input. Avoid saving real responses to disk. A synthetic page for a first check is `{"data":[{"id":"sample-1"},{"id":"sample-2"}]}`.
3. Send the page again in reverse order. Expect two new observations initially, then zero new and two duplicates. Only IDs are used. The client processes up to 100 records and 2 MiB per page. Use a smaller page if necessary. This is a sampled comparison, not a queue or ongoing subscription.

## Contract and recovery

POST /v1/notification-observations accepts application/json with exactly type `notification.observed.v1` and id (HMAC-SHA256 of the domain-separated source ID). The single permitted caller is the holder of the observation key. Its timestamp and HMAC cover the method, route and exact body. Reject stale timestamps beyond 30 seconds. Rotate both processes together. A key change creates a new ID space, so record a new baseline.

One empty directory per digest is both the service-owned state and the checkpoint. Independent create-only observations commute. A new marker returns 201, a replay returns 204. Stop and investigate 4xx responses. The client retries network errors and 5xx up to three attempts with jitter and a two-second deadline per attempt. On interruption or outage, restore access and replay the same page. Previously acknowledged records stay deduplicated. Keep the inbox intact through restarts and monitor disk usage. Stop with SIGTERM or Ctrl+C.

## Decision record before any cutover

The application team owns this local experiment. Record the operational owner, page count, queue age, failure rate, p95 processing time, disk growth and a target SLO in the service review. Require zero duplicate effects and zero lost observations on controlled replay. Compare against a separately scaled native worker. Without measured benefit keep the native deployment. There is no production cutover in this pilot.

Rollback by stopping the comparison client and observer. The native sender never needs to be restarted for this. A future external sender requires its own service identity, encrypted transport, a durable event source and retention policy. Drain the old owner before transfer, preserve deduplication keys and resume only one owner at the last verified checkpoint.
