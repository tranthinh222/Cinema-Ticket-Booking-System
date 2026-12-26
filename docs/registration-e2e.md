# Registration E2E

The [Playwright spec](../client/tests/e2e/registration.spec.js) covers the "Đăng ký tài khoản"
flow of spec section 2.2: register, verify the email, sign in and see the account. It runs on the
Docker Compose stack with the real API, the notification service and Mailpit. Nothing is mocked:
the spec reads the verification email from the
[Mailpit API](https://mailpit.axllent.org/docs/api-v1/) and opens the link in the browser.

Each test creates its own customer under the reserved `example.test` domain. `afterAll` deletes
those users, along with their sessions and email tokens.

## What is covered

| Test | Checks |
| --- | --- |
| A visitor registers and receives the verification email in Mailpit | The "Kiểm tra email" page names the address. Mailpit receives one email with the subject `Xác thực địa chỉ email của bạn` and a `/verify-email?token=…` link with a 43-character token. The user row is an unverified `customer` whose password is stored only as a bcrypt hash. |
| The new customer opens the link, signs in and sees the account | The link verifies the email, and opening it twice is harmless. Signing in lands on the home page with the account menu. The profile shows the email, name and phone that were entered. |
| Sign-in waits for the verified email, and a resent link replaces the old one | Signing in before verifying shows the "Email chưa được xác thực" alert and creates no session. After the one-minute cooldown, "Gửi lại email xác thực" sends a second email with a new token. The first link then shows "Liên kết không còn hiệu lực" and the new one verifies the account. |
| A broken or missing token shows the request-a-new-link form | `/verify-email` with no token or a wrong token offers the form to get a new link. |
| The form explains invalid input and sends nothing to the API | Empty fields, a bad email, a bad phone number, a short password and a confirmation that does not match all show their Vietnamese messages. No `POST /auth/register` request is sent. |
| An email that is already registered is refused, whatever its case | Registering the same address again, in upper case with spaces, shows "Email này đã được đăng ký" on the email field. The database still has one account and Mailpit still has one email. |
| The new session survives a reload and ends on sign-out | The refresh cookie is `HttpOnly`, `Secure`, `SameSite=Strict` with `Path=/api/auth`, and no token is kept in web storage. A reload of `/profile` keeps the session. Signing out revokes every refresh token in the database, a reload does not bring the session back, and `/profile` redirects to `/login`. |

## Run with an isolated stack (Linux, macOS, Git Bash)

The [test overlay](../docker/compose.registration-e2e.yml) runs the stack in its own Compose
project and binds every port to `127.0.0.1`, so it can run next to a development stack. It
allows the Playwright origin `http://127.0.0.1:4174` and raises the per-IP rate limits, because
every request of a run comes from one IP. The rest of the stack is unchanged.

Run from the repository root. Run `npm ci` once, and `npx playwright install chromium` if
Chromium is missing.

```bash
(
  set -euo pipefail
  project="cinema-register-e2e-$(openssl rand -hex 4)"
  env_file=$(mktemp)
  secret() { openssl rand -hex 24; }
  cat > "$env_file" <<EOF
POSTGRES_USER=postgres
POSTGRES_PASSWORD=$(secret)
JWT_ACCESS_SECRET=$(secret)$(secret)
NOTIFICATION_API_KEY=$(secret)
WEBHOOK_HMAC_SECRET=$(secret)
POSTGRES_PORT=55631
API_PORT=4327
MAILPIT_UI_PORT=58025
NOTIFICATION_PORT=4332
EOF
  compose=(docker compose --env-file "$env_file" -p "$project" -f docker-compose.yml -f docker/compose.registration-e2e.yml)
  trap '"${compose[@]}" down -v; rm -f "$env_file"' EXIT

  "${compose[@]}" up -d --build --wait postgres mailpit api notification
  password=$(grep '^POSTGRES_PASSWORD=' "$env_file" | cut -d= -f2-)
  E2E_DATABASE_URL="postgres://postgres:${password}@127.0.0.1:55631/cinema_api" \
  E2E_API_BASE_URL="http://127.0.0.1:4327/api" \
  E2E_MAILPIT_URL="http://127.0.0.1:58025" \
    npm run test:e2e -- registration.spec.js
)
```

## Run with an isolated stack (Windows PowerShell)

```powershell
& {
  $project = 'cinema-register-e2e-' + [Guid]::NewGuid().ToString('N').Substring(0, 8)
  $envFile = New-TemporaryFile
  $password = [Guid]::NewGuid().ToString('N')
  @(
    'POSTGRES_USER=postgres', "POSTGRES_PASSWORD=$password",
    "JWT_ACCESS_SECRET=$([Guid]::NewGuid().ToString('N'))$([Guid]::NewGuid().ToString('N'))",
    "NOTIFICATION_API_KEY=$([Guid]::NewGuid().ToString('N'))",
    "WEBHOOK_HMAC_SECRET=$([Guid]::NewGuid().ToString('N'))",
    'POSTGRES_PORT=55631', 'API_PORT=4327', 'MAILPIT_UI_PORT=58025', 'NOTIFICATION_PORT=4332'
  ) | Set-Content -LiteralPath $envFile.FullName
  $compose = @('--env-file', $envFile.FullName, '-p', $project, '-f', 'docker-compose.yml',
    '-f', 'docker/compose.registration-e2e.yml')
  try {
    docker compose @compose up -d --build --wait postgres mailpit api notification
    if ($LASTEXITCODE -ne 0) { throw 'The isolated E2E stack did not start.' }
    $env:E2E_DATABASE_URL = "postgres://postgres:$password@127.0.0.1:55631/cinema_api"
    $env:E2E_API_BASE_URL = 'http://127.0.0.1:4327/api'
    $env:E2E_MAILPIT_URL = 'http://127.0.0.1:58025'
    npm.cmd run test:e2e -- registration.spec.js
    if ($LASTEXITCODE -ne 0) { throw 'Registration E2E failed.' }
  } finally {
    docker compose @compose down -v
    Remove-Item -LiteralPath $envFile.FullName
    Remove-Item Env:E2E_DATABASE_URL, Env:E2E_API_BASE_URL, Env:E2E_MAILPIT_URL -ErrorAction SilentlyContinue
  }
}
```

If a port is busy, change the four `*_PORT` values and the URLs that use them. Playwright starts
its own Vite server on port `4174`.

## In GitHub Actions

The E2E job starts the regular stack with `docker compose up` and runs every spec in
`client/tests/e2e`. The spec uses the defaults `E2E_MAILPIT_URL=http://127.0.0.1:8025` and the
job's `E2E_DATABASE_URL`. Playwright's Vite server proxies `/api` and keeps the browser's
`Origin` header, so the job adds `http://127.0.0.1:4174` to `CORS_ORIGINS`. Without it,
`/auth/refresh` would refuse the session restore with 403. The job also raises
`RATE_LIMIT_AUTH_MAX` and `RATE_LIMIT_GLOBAL_MAX`: every request of every spec reaches the API
from the same IP through the proxy, and the production limits (40 auth requests per 15 minutes,
300 requests per minute) would refuse the later specs with 429, including the `/auth/refresh`
call that restores a session after a reload.

## Results

7 tests pass in about 16 seconds on the isolated stack. Repeated runs also pass, because every
run uses new addresses and removes its accounts.
