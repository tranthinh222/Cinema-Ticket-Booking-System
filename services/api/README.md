# Core API (`@cinema/api`)

Express service for authentication, cinema setup, ticket prices, combos, movies and genres. It uses PostgreSQL through Knex. Run npm commands from the repository root; install dependencies there with `npm ci` (Node.js 22 or newer).

## Run with Docker Compose

Copy the repository's `.env.example` to `.env` and set the required secrets. Then:

```bash
docker compose up -d --build api
docker compose ps
docker compose logs -f api
```

Compose starts PostgreSQL and automatically runs this service's migrations and demo seeds before starting the API. The default host URL is `http://localhost:3000`; `API_PORT` in the root `.env` changes the published port. See the [root README](../../README.md) for the full stack and demo accounts.

## Run on the host

Start PostgreSQL first. The repository's Compose setup can provide it:

```bash
docker compose up -d postgres
cp services/api/.env.example services/api/.env
npm run migrate:latest -w @cinema/api
npm run seed:run -w @cinema/api
npm run dev -w @cinema/api
```

Before running the npm commands, set `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER` and `DB_PASSWORD` in `services/api/.env` to the database you intend to use. When using Compose PostgreSQL from the host, use the published host port and the credentials from the root `.env`; the default database is `cinema_api`. Set `JWT_ACCESS_SECRET` to a value of at least 32 bytes and `NOTIFICATION_API_KEY` to the key used by the notification service. `PORT` defaults to `3000`; `SEED_USER_PASSWORD` optionally replaces the demo account password. Never commit either `.env` file.

`npm run dev -w @cinema/api` watches source files. For a non-watching process, use `npm start -w @cinema/api`. Database creation is handled by the Compose PostgreSQL initialization script on a new volume; the migration command creates tables in an existing database, not the database itself.

## Check the API

```bash
curl http://localhost:3000/api/health
curl 'http://localhost:3000/api/movies?limit=5'
curl 'http://localhost:3000/api/movies/autocomplete?q=phim'
curl 'http://localhost:3000/api/movies/hanh-trinh-bat-hao/share'
```

`GET /api/health` returns `{"status":"ok"}` to confirm the server responds; it does not query PostgreSQL. The movie list responds with `data` and `pagination`. Movie and genre reads are public; POST/PATCH/DELETE require an admin access token. See [movie catalog API](docs/movie-catalog-api.md) for query parameters, payloads and error codes.

The movie share endpoint returns HTML with Open Graph metadata. Set `CLIENT_ORIGIN` in `services/api/.env` to the public client URL so links from that page open the correct site.

The generated OpenAPI document is at `/openapi.json`, with Swagger UI at `/docs/`. It currently covers the registered auth, cinema setup and sales catalog operations; movie/genre endpoints are documented in the separate movie catalog guide above.

## Tests

```bash
npm test -w @cinema/api
npm run test:integration -w @cinema/api
```

The first command runs the API's Node test suite. Database-dependent tests may skip when their test connection is not configured. `test:integration` runs the movie catalog integration test; it requires `DB_NAME` and `DB_USER`, a reachable PostgreSQL database and the migrations applied. That test performs writes inside a transaction and rolls them back. Use a development or test database, not production.
