# Deployment

The image serves the page and passes `/api` to the backend. Both share one address, so the refresh cookie stays first-party and no CORS setting is needed.

```sh
docker build -t admin-frontend .
docker run -p 127.0.0.1:3000:8080 -e BACKEND_URL=http://backend:8080 admin-frontend
```

| Setting       | When it is read                           | Meaning                                |
| ------------- | ----------------------------------------- | -------------------------------------- |
| `BACKEND_URL` | Container start, or `.env` in development | Address of the backend, without a path |

The container runs without root rights and answers `/healthz`.

## Checklist

- [ ] The page is served over HTTPS. Browsers drop the `Secure` refresh cookie on plain HTTP, except on localhost.
- [ ] The backend runs with `REFRESH_TOKEN_TRANSPORT=cookie` (ASP.NET Core: `RefreshCookie__Transport=cookie`).
- [ ] The backend trusts this proxy for the visitor's address. Otherwise every visitor shares one rate limit. The backend's README names the setting.
- [ ] The backend port is not reachable from outside, so nobody can send a false address around the proxy.
- [ ] If another proxy stands in front, `nginx.conf.template` uses `$proxy_add_x_forwarded_for`.

## Security headers

`nginx.conf.template` sends a Content-Security-Policy that allows only files from this site. A script, font or image from elsewhere stays blocked until you add its address there.

## Another web server

Serve `dist/`, answer unknown addresses with `index.html`, pass `/api` to the backend, and send the same headers.
