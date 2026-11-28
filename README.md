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

Run a script in a specific workspace:

```bash
npm run <script> -w client
npm run <script> -w @cinema/api
```

Add a shadcn/ui component (run inside `client/`):

```bash
npx shadcn@latest add <component>
```

## Workflow

- Never push directly to `main`; create a branch (`feature/...`, `fix/...`) and open a Pull Request.
- Every Pull Request needs at least one approving review from another member before merging.
- Never commit secrets (database passwords, JWT keys, API keys); use environment variables and commit only `.env.example`.

## Conventions

- Code, database tables/columns, API endpoints, JSON fields, commit messages and documentation are written in **English**.
- User-facing UI text is in **Vietnamese** (with diacritics), as required by the project specification.
