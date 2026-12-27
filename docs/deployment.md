# Deployment on a VPS

The whole system runs on one VPS with Docker Compose. Caddy is the only public entry point: it serves the React SPA, proxies the Core API, the mock payment gateway and the Mailpit UI, and obtains HTTPS certificates from Let's Encrypt.

| URL | Target |
| --- | --- |
| `https://<domain>/` | React SPA (built inside the Caddy image) |
| `https://<domain>/api/*` | Core API, including SSR share pages |
| `https://<domain>/docs/` | Swagger UI of the Core API (`/openapi.json` for the document) |
| `https://pay.<domain>/` | Mock payment gateway, Swagger UI at `/docs/` |
| `https://mail.<domain>/` | Mailpit UI behind basic auth, to read e-tickets during the demo |

The demo deployment uses `starreel.duckdns.org`. Every hostname is read from `.env`, so another domain only needs new values there.

## Why one origin

The SPA and the API share one origin. The refresh token cookie therefore stays `HttpOnly`, `Secure`, `SameSite=Strict` and limited to `/api/auth` (Section 3.1), the browser needs no CORS, and the API sees the real client IP through one trusted proxy hop (`TRUST_PROXY=1`), so rate limits apply per visitor. Docker publishes container ports past `ufw`, so `docker/compose.prod.yml` removes the host ports of PostgreSQL, Mailpit and the three services; only Caddy listens on 80 and 443.

## Files

- `docker/compose.prod.yml`: production overrides (no internal host ports, public origins, demo password, Caddy service).
- `docker/caddy.Dockerfile`: builds the SPA with `VITE_API_BASE_URL=/api`, scans the bundle for secrets and copies it into the Caddy image.
- `docker/Caddyfile`: routing, security headers, asset caching and Mailpit basic auth.
- `scripts/generate-prod-env.mjs`: prints a `.env` with fresh secrets. It uses Node built-ins only and runs through Docker.

## First deployment

1. Prepare the VPS (Ubuntu): install Git and Docker, add the user to the `docker` group, and allow only SSH, 80 and 443 in `ufw`.
2. Point the domain to the VPS IP. On DuckDNS one name such as `starreel` also resolves `pay.starreel.duckdns.org` and `mail.starreel.duckdns.org`.
3. Clone the repository, for example with a read-only deploy key.
4. Create `.env` in the repository root:

   ```sh
   docker run --rm -v "$PWD":/app -w /app node:22-alpine \
     node scripts/generate-prod-env.mjs starreel.duckdns.org > .env
   chmod 600 .env
   ```

   The command prints the demo account password and the Mailpit password. Save both. Then hash the Mailpit password and put it in `.env`, inside single quotes because the hash contains `$`:

   ```sh
   docker run --rm caddy:2-alpine caddy hash-password --plaintext '<mailpit password>'
   # MAILPIT_UI_PASSWORD_HASH='$2a$14$...'
   ```

5. Start the stack:

   ```sh
   docker compose -f docker-compose.yml -f docker/compose.prod.yml up -d --build
   ```

   The first start creates the databases, runs migrations and loads the demo data. Caddy needs ports 80 and 443 reachable from the Internet to obtain certificates.

6. Check `https://<domain>/`, `https://<domain>/docs/`, a booking with the mock payment, and the e-ticket in `https://mail.<domain>/`.

## Updating

```sh
git pull
docker compose -f docker-compose.yml -f docker/compose.prod.yml up -d --build
```

Migrations run on start. Seeds skip existing rows, and reseeding keeps existing account passwords.

## Demo accounts

The seed creates `admin@cinema.local`, `manager.saomai@cinema.local`, `staff.saomai@cinema.local`, `customer@cinema.local` and `customer.unverified@cinema.local`. In production all of them use `SEED_USER_PASSWORD` from `.env`, never the development default, because the site is public. Share that password only with the team and the lecturer.

## Operations

- Logs: `docker compose -f docker-compose.yml -f docker/compose.prod.yml logs -f api`.
- Database backup: `docker compose -f docker-compose.yml -f docker/compose.prod.yml exec postgres pg_dumpall -U postgres > backup.sql`.
- Certificates and Caddy state live in the `caddy-data` volume; keep it so restarts do not request new certificates.
- Changing a secret in `.env` needs `up -d` again for the services that read it.
