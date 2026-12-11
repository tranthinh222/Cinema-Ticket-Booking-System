# Cinema Ticket Booking System

Web Programming course project – an online movie ticket booking platform for a cinema chain in Vietnam.

## Project structure

```
.
├── client/                # React SPA (Vite, Tailwind CSS, shadcn/ui)
├── services/
│   ├── api/               # Core service: auth, cinemas, movies, showtimes, bookings, reports
│   ├── payment/           # Mock payment service
│   └── notification/      # Notification service: emails, QR e-tickets
└── packages/
    └── shared/            # Shared zod schemas and constants (frontend & backend)
```

This project uses **npm workspaces**: run `npm install` once at the repository root.

## Requirements

- Node.js >= 22
- npm >= 10

## Getting started

```bash
npm install        # install dependencies for all workspaces
npm run dev        # start the client at http://localhost:5173
npm run build      # build all workspaces
npm run lint       # lint all workspaces
npm test           # run tests in all workspaces
```

## Running with Docker Compose

The whole backend stack runs with Docker Compose: PostgreSQL (one server with three databases
`cinema_api`, `cinema_payment`, `cinema_notification`), Mailpit and the three backend services.

```bash
cp .env.example .env               # local development values
docker compose up -d --build       # start everything
docker compose ps                  # check health status
docker compose logs -f api         # follow logs of one service
docker compose down                # stop (add -v to also delete the database volume)
```

| Service      | URL                          |
| ------------ | ---------------------------- |
| api          | http://localhost:3000        |
| payment      | http://localhost:3001        |
| notification | http://localhost:3002        |
| Mailpit UI   | http://localhost:8025        |
| PostgreSQL   | `localhost:5432` (user/password from `.env`) |

Host ports can be changed in `.env` (e.g. `POSTGRES_PORT=5433` if a local PostgreSQL already uses 5432).
The database init script in `docker/postgres/init/` only runs when the volume is first created;
run `docker compose down -v` to recreate the databases from scratch.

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

```bash
npm run migrate:latest -w @cinema/api    # create/upgrade the cinema_api schema
npm run seed:run -w @cinema/api          # demo cinemas, rooms, prices and accounts (idempotent)
```

Demo accounts (password `Cinema@123`, or `SEED_USER_PASSWORD` if set when seeding):

| Role     | Email                              | Notes                                   |
| -------- | ---------------------------------- | --------------------------------------- |
| admin    | `admin@cinema.local`               |                                         |
| manager  | `manager.saomai@cinema.local`      | Cinema "Rạp mẫu Sao Mai"                |
| staff    | `staff.saomai@cinema.local`        | Cinema "Rạp mẫu Sao Mai"                |
| customer | `customer@cinema.local`            |                                         |
| customer | `customer.unverified@cinema.local` | Email not verified (verification flow)  |

Database integration tests are skipped unless a local test database URL is set, e.g.
`AUTH_TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/cinema_api npm test -w @cinema/api`
(they run in a throwaway schema inside a rolled-back transaction).

## Workflow

- Never push directly to `main`; create a branch (`feature/...`, `fix/...`) and open a Pull Request.
- Every Pull Request needs at least one approving review from another member before merging.
- Never commit secrets (database passwords, JWT keys, API keys); use environment variables and commit only `.env.example`.

## Conventions

- Code, database tables/columns, API endpoints, JSON fields, commit messages and documentation are written in **English**.
- User-facing UI text is in **Vietnamese** (with diacritics), as required by the project specification.
