# Deployment decision · keep the core modular

Status · The modular monolith remains the default. Split the worker when deliveries need independent restarts or capacity. The notification observer is an opt-in local experiment. There is no evidence for a production cutover or a new sender.

## Boundaries

One versioned release owns the API and its migrations. Domain modules own their repositories. Depend on a public service or a small interface defined by the caller. Keep dependency direction acyclic. A controller calls the service, which authorizes the operation and writes its domain changes and required outbox rows in one transaction. No SMTP transaction belongs in that path.

The API and native worker use the same application database. This permits transactional enqueueing and retries. Splitting the processes does not grant another service direct database access. Run migrations only once and keep both processes compatible with the schema throughout rollout.

## Choosing an operating mode

| Decision | Evidence to collect | Recovery |
| --- | --- | --- |
| One application release | Request p95, saturation and oldest waiting job | Restore the prior compatible application release. |
| Independent worker | Backlog age, lease recovery time, retries, duplicate effects and queue drain rate | Stop new claims, drain leases, restore the previous worker image and resume. Leave job IDs and checkpoints intact. |
| Independent notification observer | Count unique authorized IDs, failed comparisons, p95 observation latency, disk use and ownership cost | Stop comparison and observation. The original sender remains active. Replay the same page after recovery. |

In the split profile, plain Compose startup excludes the worker. A second command starts it with the background profile. For manual installs run the framework's own command in a separate process. The generated guide resolves the command for the current project, including its .NET namespace and Python lock state.

## Notification experiment

The application team owns the local pilot. An authorized API client passes one page to the comparison tool. Only keyed digests enter the service. The service owns a private checkpoint directory. It has no mail transport, application credential or queue lease. Repeated or reversed observations converge on the same marker set. See the [event contract and recovery procedure](../create-ridhuan-backend/src/OBSERVER.md).

Acceptance requires zero duplicate markers, no missing observations after replay and an API that remains ready while the consumer is offline. No production throughput, availability or cost SLO has been measured. Stop extraction if independent worker scaling meets the need. Before transferring ownership, document the named on-call team, target SLO, baseline and measured benefit. Provide durable delivery, independent data retention and encrypted service authentication first. Quiesce the original sender before any transfer. A rollback must stop the new writer and restore the previous writer at the agreed checkpoint. SMTP delivery itself remains at least once.
