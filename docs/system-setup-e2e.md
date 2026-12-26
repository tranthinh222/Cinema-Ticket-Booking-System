# System setup E2E

The [Playwright spec](../client/tests/e2e/system-setup.spec.js) drives the real Admin UI and Core API. It verifies the Core health response and existing seed data, creates a temporary verified Admin in the test database and signs in through the UI. One scenario creates a cinema, room, couple seat, cinema-specific ticket price, combo and movie. It edits the movie and verifies the saved views after a full reload and another sign-in. It also checks stored seat, combo and movie values in PostgreSQL. The test uses unique fixture names and removes its own rows in foreign-key order. It makes no HTTP fixture substitutions.

The scenario also uses the Admin showtime screen to schedule the edited movie in the newly created room and open it for sale. It checks the scheduled time and room in PostgreSQL, reloads the Admin page, and finds the showtime under the on-sale filter. PostgreSQL must retain the on-sale status and contain an available copy of the room's couple seat for that showtime. Cleanup deletes the test showtime and its seat snapshot before deleting the room and movie.

## Run on Windows PowerShell

Use Docker Compose **2.24.4 or later** for the test overlay's port override. Run from the repository root in a fresh PowerShell window. Run `npm.cmd ci` once if dependencies have not been installed. If Chromium is missing, run `npx.cmd playwright install chromium`.

The existing [Compose stack](../docker-compose.yml) applies Core migrations and seeds on API startup. The [test overlay](../docker/compose.system-setup-e2e.yml) creates the dedicated Core database through the PostgreSQL image's `POSTGRES_DB` setting and checks that database over TCP. The overlay mounts only its data volume, so Windows checkout line endings cannot affect a bind-mounted init script. A fresh Compose project isolates the network and PostgreSQL volume. This command starts only Core and PostgreSQL. Payment and Notification are outside this scenario.

```powershell
& {
  $project = 'cinema-setup-e2e-' + [Guid]::NewGuid().ToString('N').Substring(0, 8)
  $envFile = New-TemporaryFile
  $env:POSTGRES_USER = 'postgres'
  $env:POSTGRES_PASSWORD = [Guid]::NewGuid().ToString('N')
  $env:JWT_ACCESS_SECRET = [Guid]::NewGuid().ToString('N') + [Guid]::NewGuid().ToString('N')
  $env:NOTIFICATION_API_KEY = [Guid]::NewGuid().ToString('N')
  $env:POSTGRES_PORT = '55621'
  $env:API_PORT = '4317'
  $env:E2E_DATABASE_URL = "postgresql://postgres:$($env:POSTGRES_PASSWORD)@127.0.0.1:$($env:POSTGRES_PORT)/cinema_system_setup_e2e"
  $env:E2E_API_BASE_URL = "http://127.0.0.1:$($env:API_PORT)/api"
  $compose = @('--env-file', $envFile.FullName, '-p', $project, '-f', 'docker-compose.yml',
    '-f', 'docker/compose.system-setup-e2e.yml')

  try {
    Write-Host "E2E Compose project: $project"
    docker compose @compose config --quiet
    if ($LASTEXITCODE -ne 0) { throw 'Invalid Compose test configuration.' }
    docker compose @compose up -d --build --wait postgres api
    if ($LASTEXITCODE -ne 0) { throw 'The isolated E2E stack did not start.' }
    Invoke-RestMethod "$env:E2E_API_BASE_URL/health"
    npm.cmd run test:e2e -- system-setup.spec.js
    if ($LASTEXITCODE -ne 0) { throw 'System setup E2E failed.' }
  } finally {
    docker compose @compose down
    Remove-Item -LiteralPath $envFile.FullName
    Remove-Item Env:POSTGRES_PASSWORD, Env:JWT_ACCESS_SECRET, Env:NOTIFICATION_API_KEY,
      Env:E2E_DATABASE_URL, Env:E2E_API_BASE_URL -ErrorAction SilentlyContinue
  }
}
```

If a host port is busy, choose unused values for `POSTGRES_PORT` and `API_PORT` before running. Playwright starts its own Vite server at port `4174`. Use the unique project name printed by the script when inspecting Docker resources. The cleanup stops only that Compose project and preserves volumes. Close the PowerShell window when done.

The existing GitHub Actions E2E job runs the regular Compose stack in its own runner. The spec accepts that job's `cinema_api` URL on GitHub Actions. The root `npm run test:e2e` command also accepts `cinema_api` when it creates its own isolated, disposable Compose project. A manually supplied local stack still requires `cinema_system_setup_e2e`. Playwright failure traces can contain fixture form inputs, so treat them as test artifacts.

## Check discovery without Docker

```powershell
npm.cmd run test:e2e -- --list system-setup.spec.js
```

Expected output is one test in one spec. Discovery confirms that Playwright can load the test. A full pass requires Docker Compose, the seeded test stack and a real browser.
