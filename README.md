# Cinema Ticket Booking System

Web Programming course project – an online movie ticket booking platform for a cinema chain in Vietnam.

## Project structure

```
.
├── client/                # React SPA (Vite, Tailwind CSS, shadcn/ui)
├── services/
│   ├── api/               # Core service: auth, cinemas, movies, showtimes, bookings, reports
│   ├── payment/           # Payment service: mock checkout and SePay VietQR
│   └── notification/      # Notification service: emails, QR e-tickets
└── packages/
    └── shared/            # Shared zod schemas and constants (frontend & backend)
```

This project uses **npm workspaces**. Run `npm ci` once at the repository root.

- [Architecture](docs/architecture.md) explains the service-oriented design, service contracts and the booking-payment flow.
- [Team workflow](docs/workflow.md) describes branching, commits, Pull Request review and CI/CD.
- [Frontend](client/README.md) provides the customer and admin SPA and calls Core over HTTP.
- [Frontend architecture report](client/docs/frontend-architecture.md) documents its rendering flow and CSR/SSR tradeoffs.
- [Core API](services/api/README.md) owns the cinema catalog, identity, scheduling, holds, booking reads and sales reporting. It calls Notification for email verification.
- [Payment](services/payment/README.md) owns payment transactions (mock checkout or SePay VietQR) and outgoing webhook delivery. Its configured destination is the Core payment webhook.
- [Notification](services/notification/README.md) owns email delivery records and sends mail through SMTP. Local Compose uses Mailpit.
- [Database design](docs/database-design.md) documents the current ERD, columns, constraints and indexes across all three databases.
- [Security report](docs/security-report.md) documents Section 3.1 security verification results and server-to-server security mechanisms.
- [Deployment](docs/deployment.md) explains the single-VPS production setup with Caddy, HTTPS and the demo domain.

## Requirements

- Node.js >= 22
- npm >= 10

## Getting started

```bash
npm ci             # install dependencies from the lockfile
npm run dev        # start the client at http://localhost:5173
npm run build      # build all workspaces
npm run lint       # lint all workspaces
npm test           # run tests in all workspaces
```

## Running with Docker Compose

The whole backend stack runs with Docker Compose: PostgreSQL (one server with three databases
`cinema_api`, `cinema_payment`, `cinema_notification`), Mailpit and the three backend services.

```powershell
Copy-Item .env.example .env
```

Set local values for `POSTGRES_PASSWORD`, `JWT_ACCESS_SECRET`, and `NOTIFICATION_API_KEY` in `.env` before starting Compose. For Payment internal calls and outgoing signed delivery, configure `INTERNAL_API_KEY_HASH` and `WEBHOOK_HMAC_SECRET` as described in the [Payment README](services/payment/README.md). To sign api → notification calls with Ed25519 service tokens, run `npm run service-token:keys -w @cinema/notification` and put the two printed lines in `.env` (see [server-to-server security](docs/notification-s2s-security.md)). Keep all secret values in local environment configuration.

```powershell
docker compose config --quiet
docker compose up -d --build
docker compose ps
docker compose logs -f api
```

| Service      | URL                          |
| ------------ | ---------------------------- |
| api          | http://localhost:3000        |
| payment      | http://localhost:3001        |
| notification | http://localhost:3002        |
| Mailpit UI   | http://localhost:8025        |
| PostgreSQL   | `localhost:5432` (user/password from `.env`) |
| Frontend (host process) | http://localhost:5173 |

In a second terminal, run `npm.cmd ci` and `npm.cmd run dev -w client` on Windows. The SPA is outside Compose. Vite proxies `/api` to Core on port 3000 by default. If the published Core port changes, set `VITE_API_BASE_URL` in `client/.env` to the corresponding URL ending in `/api` and restart Vite. Only public values belong in `VITE_*`.

Host ports can be changed in `.env` (e.g. `POSTGRES_PORT=5433` if a local PostgreSQL already uses 5432).
The [database init scripts](docker/postgres/init/) create the three databases on a fresh volume. Use `docker compose down` to stop the stack and preserve that volume.

To run only the infrastructure and start the services with `npm run dev` on the host:

```bash
docker compose up -d postgres mailpit
```

Run a script in a specific workspace:

```bash
npm run <script> -w client
npm run <script> -w @cinema/api
```

Add a shadcn/ui component (run inside `client/`):

```bash
npx shadcn@latest add <component>
```

## Database migrations and demo data

Compose runs migrations at startup for all three backends and demo seeds for Core and Payment. For host execution, create the databases first and configure the target in each service's local `.env`, using that service's `.env.example` as the template.

```powershell
npm.cmd run migrate:latest -w @cinema/api
npm.cmd run seed:run -w @cinema/api
npm.cmd run migrate:latest -w @cinema/payment
npm.cmd run seed:run -w @cinema/payment
npm.cmd run migrate:latest -w @cinema/notification
```

Core seeds catalog data, accounts and booking scenarios. Payment seeds demo transactions with identifiers aligned to Core only on fresh demo databases. Notification has migrations and no seed command. For host seeding, set `SEED_USER_PASSWORD` before the first seed to choose the demo password. See [Auth API](docs/auth-api.md#demo-accounts) for the demo sign-in guide. Reseeding preserves existing account passwords.

Demo accounts:

| Role     | Email                              | Notes                                   |
| -------- | ---------------------------------- | --------------------------------------- |
| admin    | `admin@cinema.local`               |                                         |
| manager  | `manager.saomai@cinema.local`      | Cinema "Rạp mẫu Sao Mai"                |
| staff    | `staff.saomai@cinema.local`        | Cinema "Rạp mẫu Sao Mai"                |
| customer | `customer@cinema.local`            |                                         |
| customer | `customer.unverified@cinema.local` | Email not verified (verification flow)  |

Run `npm.cmd test` for workspace tests. Before running PostgreSQL integration suites, configure dedicated local test databases using the [integration test guide](docs/api-integration-testing.md) and the service READMEs. Review the skip count because database-dependent suites can skip when their URL is missing.

## Integration status

This baseline integrates the full end-to-end cinema booking platform across all workspaces: cinema setup and pricing, movie catalog and SSR share preview, scheduling and seat holds, booking creation (`POST /api/bookings`), mock payment checkout redirect (`services/payment`), HMAC-signed payment webhook confirmation (`POST /api/webhooks/payment`) with QR ticket issuance and e-ticket email delivery (`services/notification`), customer booking history (`GET /api/bookings/mine`), guest lookup and cancellation, scoped Admin Booking, QR check-in, and sales reporting. Extensions include cookie-based refresh token rotation, password reset by email, Google sign-in, real-time seat updates over WebSocket, SePay VietQR payment and an AI assistant. See the [database design](docs/database-design.md) and [security report](docs/security-report.md) for architecture and verification details.

## Workflow

- Never push directly to `dev` or `main`; create a branch from `dev` (`feature/...`, `fix/...`, `test/...`, `docs/...`) and open a Pull Request.
- Every Pull Request needs a green CI run and at least one approving review from another member before merging.
- Write commit messages as Conventional Commits in English.
- Never commit secrets (database passwords, JWT keys, API keys); use environment variables and commit only `.env.example`.

Details are in [team workflow](docs/workflow.md).

## Conventions

- Code, database tables/columns, API endpoints, JSON fields, commit messages and documentation are written in **English**.
- User-facing UI text is in **Vietnamese** (with diacritics), as required by the project specification.
