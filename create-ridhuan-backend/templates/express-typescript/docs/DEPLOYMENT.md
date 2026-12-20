# Deployment

| Command | When |
|---|---|
| `npm run prisma:migrate:deploy` | Run it once, before the new version starts |
| `npm run seed:prod` | Run it only to create the first administrator |
| `npm start` | Run it every API instance |
| `npm run worker` | Run it one or more instances, when email is on |

Starting the API never changes the schema or creates accounts.

## Checklist

- [ ] Every secret in `.env` is random. Startup refuses known placeholders in production.
- [ ] Migrations ran before the new version starts. Keep them compatible with the version that is still running.
- [ ] `CORS_ORIGINS` lists the exact addresses of your frontend, unless it shares the API's address.
- [ ] Behind a proxy, `TRUST_PROXY_HOPS=1` matches the number of proxies you control. Otherwise all visitors share one rate limit, or can fake their address.
- [ ] With more than one instance, `APP_INSTANCE_COUNT` is set and `RATE_LIMIT_STORE=redis`.
- [ ] The database and Redis are not reachable from outside.
- [ ] A backup was restored at least once on another machine.

## Checks and rollback

Send traffic only to instances whose `/ready` answers 200. To go back, start the previous version again and leave added tables in place. Correct a wrong migration with a new one.

Not verified by this template: load, failover and recovery in your environment.
