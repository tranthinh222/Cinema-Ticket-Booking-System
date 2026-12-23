# Cinema setup and booking integration tests

The suites send HTTP requests to the real Express routes and use dedicated PostgreSQL test databases. The setup and scope suites also check transaction behavior directly. The project uses its existing Node test runner and HTTP helpers for these checks.

## Endpoint coverage

All endpoint paths below start with `/api`.

| Endpoint | Successful requests | Error cases |
| --- | --- | --- |
| `GET /cinemas`, `GET /cinemas/{cinemaId}` | List and paginate cinemas; read an existing cinema by ID | Invalid pagination or ID gives `400`; a removed cinema gives `404` |
| `POST /cinemas`, `PATCH /cinemas/{cinemaId}`, `DELETE /cinemas/{cinemaId}` | Admin creates, updates and deletes an unreferenced cinema | Missing/forbidden credentials give `401/403`; invalid body gives `400`; duplicate slug or referenced cinema gives `409` |
| `GET /cinemas/{cinemaId}/rooms`, `GET /cinemas/{cinemaId}/rooms/{roomId}` | List and paginate only the selected cinema's rooms; read a matching room | Invalid pagination gives `400`; missing parent, removed room or wrong parent gives `404` |
| `POST /cinemas/{cinemaId}/rooms`, `PATCH /cinemas/{cinemaId}/rooms/{roomId}`, `DELETE /cinemas/{cinemaId}/rooms/{roomId}` | Admin creates, updates and deletes an unreferenced room | Invalid fields give `400`; missing or wrong parent gives `404`; duplicate or referenced room gives `409`; shrinking past the seat layout gives `422`. The auth matrix also covers `401/403`. |
| `GET/POST/PATCH /cinemas/{cinemaId}/rooms/{roomId}/seats`, `GET/PATCH/DELETE /cinemas/{cinemaId}/rooms/{roomId}/seats/{seatId}` | Read the fixed layout, edit seats, swap positions in a batch and delete an unreferenced seat | Wrong parent gives `404`; overlaps give `409`; invalid spans or positions give `422`. A PostgreSQL failure midway through a batch rolls back the entire edit. |
| `GET /ticket-prices`, `GET /ticket-prices/{id}` | Paginate by scope and dimensions; read chain and cinema prices | Invalid filters or ID give `400`; a missing price gives `404` |
| `POST /ticket-prices`, `PATCH /ticket-prices/{id}`, `DELETE /ticket-prices/{id}` | Admin creates, updates and deletes prices through HTTP | Invalid prices or empty patches give `400`; missing IDs give `404`; actual PostgreSQL unique and foreign-key conflicts give `409`. The auth matrix also covers `401/403`. |
| `GET /admin/bookings` | Filter by code, status and allowed cinema; paginate with stable ordering and a consistent total. An expired order is counted only in the assigned Manager's scope. | Missing/invalid/expired tokens give `401`; unauthorized roles, missing assignments and a Manager's explicit cinema filter give `403`; invalid filters give `400` |
| `GET /admin/bookings/{id}` | Read a scoped booking with stored seats, combo prices and lifecycle fields | Invalid ID gives `400`; wrong role gives `403`; a nonexistent or out-of-scope booking gives the same `404` |

Public setup and catalog reads remain available across cinemas. The Manager assignment applies to protected booking reads. Setup and catalog writes require Admin access. The authorization suite checks that rejected writes leave its fixture tables unchanged. Combo CRUD and its public active filter are covered by the existing catalog and authorization suites.

## Run on Windows PowerShell

From the repository root, use a local PostgreSQL 17 instance and dedicated test databases. Create the following databases once with a PostgreSQL role permitted to create databases. If one of these test databases already exists, reuse it. Each suite creates and cleans up its own fixture schema, so it does not need the demo seed.

| Environment variable | Database |
| --- | --- |
| `CINEMA_API_TEST_DATABASE_URL` | `cinema_api_test` |
| `CINEMA_SETUP_TEST_DATABASE_URL` | `cinema_setup_test` |
| `CINEMA_CATALOG_TEST_DATABASE_URL` | `cinema_catalog_test` |
| `AUTHORIZATION_TEST_DATABASE_URL` | `cinema_authorization_test` |
| `CINEMA_SCOPE_TEST_DATABASE_URL` | `cinema_scope_test` |
| `ADMIN_BOOKINGS_TEST_DATABASE_URL` | `cinema_admin_bookings_test` |

Use the port of your test PostgreSQL instance and enter the password via the hidden prompt.

```powershell
$testPort = Read-Host 'Local PostgreSQL test port'
$testRole = Read-Host 'PostgreSQL test role'
$testPassword = Read-Host 'PostgreSQL test password' -AsSecureString
$encodedPassword = [Uri]::EscapeDataString([Net.NetworkCredential]::new('', $testPassword).Password)
$encodedRole = [Uri]::EscapeDataString($testRole)
$catalog = @{
  CINEMA_API_TEST_DATABASE_URL = 'cinema_api_test'
  CINEMA_SETUP_TEST_DATABASE_URL = 'cinema_setup_test'
  CINEMA_CATALOG_TEST_DATABASE_URL = 'cinema_catalog_test'
  AUTHORIZATION_TEST_DATABASE_URL = 'cinema_authorization_test'
  CINEMA_SCOPE_TEST_DATABASE_URL = 'cinema_scope_test'
  ADMIN_BOOKINGS_TEST_DATABASE_URL = 'cinema_admin_bookings_test'
}
foreach ($setting in $catalog.GetEnumerator()) {
  $url = "postgresql://${encodedRole}:${encodedPassword}@127.0.0.1:${testPort}/$($setting.Value)"
  [Environment]::SetEnvironmentVariable($setting.Key, $url, 'Process')
}
Remove-Variable testPassword, encodedPassword, url
```

```powershell
node --test services/api/test/cinema-api.integration.test.js services/api/test/cinema-setup.integration.test.js services/api/test/catalog.integration.test.js services/api/test/authorization-idor.integration.test.js services/api/test/scope-to-cinema.integration.test.js services/api/test/admin-bookings.integration.test.js
```

Check that `fail` and `skipped` are both zero. When a database variable is missing, the corresponding suite can skip. Close the PowerShell window when done to clear the process-scoped URLs.
