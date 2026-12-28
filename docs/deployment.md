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
- Google sign-in: set `GOOGLE_CLIENT_ID` in `.env` and add `https://<domain>` to the OAuth client's **Authorized JavaScript origins** in Google Cloud Console. The API reads it at runtime; the SPA gets it as `VITE_GOOGLE_CLIENT_ID` when the Caddy image is built, so run `up -d --build caddy api` (or redeploy) after changing it. Left empty, the Google button stays hidden.

## Continuous deployment

`.github/workflows/cd.yml` deploys `main` automatically. When the CI workflow finishes successfully for a push to `main`, the CD job connects to the VPS over SSH as the dedicated `starreel` user and runs `scripts/deploy.sh`. A manual run from the Actions tab (`workflow_dispatch`) deploys `origin/main` too. Pull requests never deploy.

`scripts/deploy.sh` fetches `origin/main`, resets the checkout to it (the VPS never edits tracked files; `.env` is ignored by Git and stays), runs `docker compose ... up -d --build --remove-orphans`, waits until every service with a health check is healthy, checks `https://<domain>/api/health`, and prunes dangling images. A lock file prevents two deployments from overlapping, and a failed step makes the CD job fail with the container logs.

The SSH key of GitHub Actions is pinned to the deploy script with `command="..."` in `authorized_keys`, so a leaked key can only trigger a deployment, not open a shell. The host key of the VPS is pinned in a secret, so the job refuses a different server.

### One-time setup on the VPS

Run as the admin user. The stack keeps its data because the compose project name (`starreel`) and therefore the volumes do not depend on the directory.

```sh
# 1. A user that may run Docker but has no sudo
sudo adduser --disabled-password --gecos "StarReel deploy" starreel
sudo usermod -aG docker starreel

# 2. Move the checkout and its .env under /opt/starreel, owned by that user
docker compose -f docker-compose.yml -f docker/compose.prod.yml down   # keeps volumes
sudo mkdir -p /opt/starreel
sudo mv ~/Cinema-Ticket-Booking-System /opt/starreel/app
sudo chown -R starreel:starreel /opt/starreel

# 3. Read access to GitHub for git fetch: a read-only deploy key of the starreel user
sudo -u starreel ssh-keygen -t ed25519 -N "" -C "starreel-vps-pull" -f /home/starreel/.ssh/github_pull
sudo -u starreel tee /home/starreel/.ssh/config >/dev/null <<'CFG'
Host github.com
  User git
  IdentityFile ~/.ssh/github_pull
  IdentitiesOnly yes
CFG
sudo cat /home/starreel/.ssh/github_pull.pub   # add as a read-only Deploy key on GitHub
sudo -u starreel ssh -o StrictHostKeyChecking=accept-new -T git@github.com   # accept GitHub once

# 4. Start the stack once from the new place
sudo -u starreel bash /opt/starreel/app/scripts/deploy.sh

# 5. The key GitHub Actions uses to log in, pinned to the deploy script
ssh-keygen -t ed25519 -N "" -C "github-actions-cd" -f ./cd_key
echo "command=\"/opt/starreel/app/scripts/deploy.sh\",no-port-forwarding,no-agent-forwarding,no-X11-forwarding,no-pty $(cat ./cd_key.pub)" \
  | sudo -u starreel tee -a /home/starreel/.ssh/authorized_keys >/dev/null
sudo chmod 600 /home/starreel/.ssh/authorized_keys
cat ./cd_key            # copy into the VPS_SSH_KEY secret, then: shred -u ./cd_key ./cd_key.pub
ssh-keyscan -t ed25519 "$(curl -4s ifconfig.me)" 2>/dev/null   # VPS_KNOWN_HOSTS (add -p PORT if SSH is not on 22)
```

### GitHub settings

In the repository, open **Settings → Environments**, create `production`, and add these secrets there (or under **Settings → Secrets and variables → Actions**):

| Secret | Value |
| --- | --- |
| `VPS_HOST` | Public IP of the VPS |
| `VPS_USER` | `starreel` |
| `VPS_PORT` | SSH port, only if it is not 22 |
| `VPS_SSH_KEY` | Private key `cd_key` from step 5 |
| `VPS_KNOWN_HOSTS` | Line printed by `ssh-keyscan` in step 5 |

The environment can also require a reviewer before each deployment. After the first green CD run, later updates only need a merge into `main`.
