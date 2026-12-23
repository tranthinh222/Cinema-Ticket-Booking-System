# Core API (`@cinema/api`)

Express service for authentication, cinema setup, ticket prices, combos, movies, guest booking cancellation, and sales reports. It uses PostgreSQL through Knex. Run npm commands from the repository root; install dependencies there with `npm ci` (Node.js 22 or newer).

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

Guest lookup and cancellation are available at `GET /api/guest-bookings/:code` and `POST /api/guest-bookings/:code/cancel` with JSON `{ "phone": "0900000001" }`. Only guest bookings are returned, and cancellation checks the booking phone. The lookup response includes the cancellation deadline, showtime end, poster, seat prices and booking amounts without personal contact details or QR tokens. Cancellation requires at least three hours before showtime. It marks the whole booking and its tickets as cancelled and releases the seats; completed payments stay recorded without refunds. A new database seeds `DEMOBK02` as pending; reseeding does not reset it after it is cancelled. Both public endpoints allow five requests per minute per IP and booking code, returning `429` with `Retry-After` when exceeded. The limiter is per API process; a shared rate-limit store is needed for multiple replicas.

`GET /api/reports/sales?from=2026-12-01&to=2026-12-31` requires an admin or manager bearer token. Optional `movie_id` and `cinema_id` filter the results; managers are restricted to their assigned cinema. Revenue follows the showtime's date in Asia/Ho_Chi_Minh and includes only applied `payment.succeeded` events. The response contains `summary`, `byDay`, `byMovie`, and `byCinema`. Each group includes `soldTickets` (tickets belonging to successfully paid bookings, including later cancellations), `tickets` (currently active tickets), `capacity`, and `occupancyPercent` (`tickets / capacity * 100`).

The generated OpenAPI document is at `/openapi.json`, with Swagger UI at `/docs/`. It currently covers the registered auth, cinema setup and sales catalog operations; movie/genre endpoints are documented in the separate movie catalog guide above.

## Tests

```bash
npm test -w @cinema/api
npm run test:integration -w @cinema/api
```

The first command runs the API's Node test suite. Set `DATABASE_URL` to a dedicated local PostgreSQL test database to run the movie catalog, booking/cancellation, and sales report integration tests in CI and locally. Each test creates its own schema inside a transaction and rolls it back. The specific `MOVIE_CATALOG_TEST_DATABASE_URL`, `BOOKINGS_TEST_DATABASE_URL`, and `REPORTS_TEST_DATABASE_URL` variables override `DATABASE_URL` when needed. `test:integration` runs only the movie catalog integration test. Database-dependent tests skip when no test URL is set.
