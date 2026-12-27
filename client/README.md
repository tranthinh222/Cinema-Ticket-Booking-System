# Client

React 19 SPA with Vite, React Router 8 (Data Mode), TanStack Query 5,
Tailwind CSS 4 and shadcn/ui. Source code is JavaScript/JSX; `@/` resolves to `src/`.
See the [frontend architecture and CSR/SSR report](docs/frontend-architecture.md)
for the rendering decision and implementation evidence.

## Run locally

From the repository root:

```bash
npm ci
cp client/.env.example client/.env
npm run dev -w client
npm run lint -w client
npm test -w client
npm run build -w client
npm run preview -w client
```

The customer shell can render while the backend is offline. Home, movie list,
movie detail and admin movie management read from Core. Start Core and PostgreSQL
with migrations and seeds applied to see real data. The client runs on the host
when using the [Compose backend](../README.md#running-with-docker-compose).

`VITE_API_BASE_URL` includes the API prefix, for example
`http://localhost:3000/api`. Without it, requests use `/api` on the SPA origin;
Vite proxies this path to port 3000 during development. Configure a reverse proxy
for the same-origin path on a deployed SPA. Vite reads env changes at startup, so
restart the dev server after editing `.env`. All `VITE_*` values are public.
The API must allow the configured client origin through CORS.

## Architecture at a glance

`index.html` contains an empty React root. `src/main.jsx` mounts `App` with
`createRoot`; `App` provides TanStack Query, in-memory authentication and the
React Router browser router. Route modules load lazily. Pages request business
data through `src/lib/api-client.js` and Core REST endpoints; Query caches server
state, while URL parameters, auth context and the booking reducer hold their
respective client state. Core, Payment and Notification remain separate services.
The movie share URL is HTML rendered by Core for metadata and previews; the
React application itself is client-side rendered and does not hydrate that page.

## Structure and routes

- `src/app/routes.jsx`: nested route objects and lazy page imports.
- `src/app/router.js`: browser router, created once outside React rendering.
- `src/layouts/customer-layout.jsx`: shared customer navigation, footer, Outlet,
  route transition status, focus management and scroll restoration.
- `src/pages/`: lazy modules exporting `Component`.
- `src/components/common/`: initial loading and route error UI.
- `src/lib/query-client.js`: Query client and a factory for isolated tests.
- `src/lib/api-client.js`: JSON fetch wrapper and `ApiError`.
- `src/lib/formatters.js`: Vietnamese đồng and Vietnam date/time formatting.
- `src/components/ui/`: existing shadcn/ui components.

| URL | Purpose |
| --- | --- |
| `/` | Home with now-showing and coming-soon movies from Core |
| `/movies`, `/movies/:slug` | Search, filter and view movie details |
| `/showtimes`, `/showtimes/:id/seats` | Find showtimes and hold seats |
| `/booking/:showtimeId`, `/booking/result` | Confirm a booking, redirect to mock payment and show its return status |
| `/guest-bookings`, `/tra-cuu-ve` | Guest ticket lookup and cancellation |
| `/booking-history` | Signed-in customer's booking history |
| `/profile` | Signed-in user's name, phone and password |
| `/admin/movies`, `/admin/bookings`, `/admin/reports` | Representative admin catalog, booking and sales routes |
| `/admin/users` | Admin user list: roles, cinema assignment and disabling accounts |
| `/login`, `/register`, `/verify-email` | Authentication and email verification |
| `*` | Not-found page inside the customer layout |

Add a page module exporting `Component` and a child route with
`lazy: () => import('@/pages/your-page')`. Use `Link`/`NavLink` for SPA navigation.
For future data routes, export `loader`/`action` from the lazy module when needed.
Use Query for server state and keep filters in URL search parameters. Do not add a
second cache in Context. Auth and checkout state belong to their respective modules.

The root error boundary handles loader/render/lazy-import failures without exposing
stack traces or server messages. Initial lazy loading uses `HydrateFallback`;
subsequent navigation keeps the current page visible and announces loading.

Production hosting must rewrite non-asset SPA URLs (including `/movies/:slug`)
to `index.html`, while keeping `/api` routes separate. Configure these rules on
the deployment host; Vite's development proxy covers local development only.

## API and Query usage

```jsx
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api-client";

const query = useQuery({
	queryKey: ["movies", { page }],
	queryFn: ({ signal }) => api(`/movies?page=${page}`, { signal }),
});
```

Use `URLSearchParams` for user-entered filters and `encodeURIComponent` for path values.

```js
await api("/admin/bookings?page=1&limit=20", { token: accessToken, signal });
```

Checkout sends the confirmed seat hold and customer details to Core with
`POST /bookings`, then redirects to the mock payment URL returned by Core. The
payment webhook confirms the booking and issues tickets on success; the return
page alone is not the authoritative payment record. See the
[Core route inventory](../services/api/README.md#check-the-api).

The wrapper serializes JSON, sets Accept/Content-Type, returns parsed data (or
`null` for an empty response), and throws `ApiError` for non-2xx HTTP responses.
`error.status` and `error.data` are available to feature code for validation.
Do not render raw server errors or HTML. Network errors and AbortError propagate.
Request paths must stay under the configured base URL. Bodies are JSON only;
file uploads should use a separate helper.

Cookies are omitted by default. Auth endpoints needing refresh cookies must
explicitly pass `credentials: 'include'` and use the server's Origin/CSRF checks.
The wrapper does not persist tokens or automatically refresh/replay requests.

Queries are fresh for one minute and inactive data is collected after five minutes.
Stale queries retain TanStack's focus/reconnect refetch behavior. Network/5xx
failures retry once; 4xx and aborts do not retry. Mutations never retry automatically.
Override timing per feature: seat availability needs its own polling/stale settings.

## Authentication

`AuthProvider` (`src/auth/auth-provider.jsx`) holds `{ session, expired }` in Context
with `useReducer`. Import the hooks from `@/lib/session`:

- `useAuth()`: `{ session, expired, restoring, notice, signIn, signOut, updateUser }`.
  `updateUser(user)` shows a saved profile without a new token; `signOut({ notice })`
  ends the session with a message for the login page (used after a password change).
- `useSession()`: `{ user, token, expiresAt }`, or `null` for a guest.
- `adminRequest(path, options)`: API call with the admin's token. A 401 ends the session.

The access token stays in memory. The API also sets an HttpOnly refresh cookie at
sign-in, so the session survives a reload: on start-up `AuthProvider` calls
`/auth/refresh` (pages behind `RequireRole` wait for it), renews the access token a
minute before it expires, and calls `/auth/logout` on sign-out. Requests that carry
the cookie use `credentials: "include"` (`src/auth/session-api.js`); only one refresh
runs at a time, across tabs too, because the API treats a reused refresh token as
theft. Private cached queries are cleared when the user changes.

The cookie is `SameSite=Strict`: the SPA and the API must be on the same site
(`localhost` in development; in production, serve `/api` from the SPA domain).

To protect a route, set `handle: { roles: ["customer"] }` on it and wrap its layout
or page in `RequireRole` (`src/auth/require-role.jsx`), as the admin layout does.
Guests go to `/login` and come back afterwards; other roles see an access message.
This only guides navigation: the API must check every request.

Forms use react-hook-form with the zod schemas in `src/auth/schemas.js`, which
mirror the API limits. `FormField` links labels, hints and errors to the input.

## Intl formatting

Use `formatVnd(amount)` for numeric VND amounts and
`formatVietnamDateTime(value)` for `Date` values or ISO timestamps with an
explicit timezone (`Z` or an offset). For example, `2026-12-05T17:30:00Z`
displays as `06/12/2026, 00:30` in `Asia/Ho_Chi_Minh`. Avoid timestamps
without a timezone because JavaScript interprets them using the runtime's local
timezone.

## Scope and validation

The client now covers customer discovery, seat selection, guest checkout,
ticket lookup and cancellation, booking history, and the implemented admin
modules. Vitest checks components and utilities; the browser accessibility
suite uses mocked API responses, while the separate guest-flow E2E exercises
Core, Payment and PostgreSQL through the actual UI.

```bash
# From the repository root, after building:
bash scripts/scan-dist-secrets.sh client/dist
```

Manual smoke check: open `/`, navigate to `/movies`, open a movie with an
available showtime, select seats, complete mock payment and look up the ticket.
Also open `/missing`, use browser Back and the keyboard skip link. Check at 360,
768 and 1280 px. Verify route-specific JS chunks in the build output.

Official references: [Data Router](https://reactrouter.com/start/data/installation),
[route objects](https://reactrouter.com/start/data/route-object),
[Query defaults](https://tanstack.com/query/latest/docs/framework/react/guides/important-defaults).

## Customer UI direction

The foundation uses a light cinema identity rather than a streaming catalog:
background `#F6F7FC`, white surfaces, ink `#20243D`, secondary text `#596078`,
violet actions `#5940B5`, and soft violet `#EAE5FA`. These map to shared semantic
shadcn tokens in `src/index.css`. Geist remains the local variable font, including
Vietnamese glyphs. Headlines scale from 36px on phones to 60px on wide screens;
body copy is 16–18px with constrained line lengths.

Layout: a compact logo/navigation row, a left-aligned headline and primary action,
and API-backed movie shelves. On phones, these stack naturally. Movie, price and
showtime data come from REST APIs; empty pages explain availability and provide
a working return link.

Shared shadcn Button, Empty and Skeleton primitives keep states consistent.
Primary controls are at least 44px high, active navigation has an underline as
well as color, focus stays visible, and reduced-motion preferences disable effects.
Admin movie mutations announce successful saves.

### Browser checks

```bash
npx playwright install chromium
npm run a11y -w client
```

Run from the repository root. The suite starts its own local Vite server. It
checks customer and admin routes at 360/768/1280px, keyboard navigation, 320px
reflow, reduced motion, console errors and axe WCAG 2.2 AA rules. Screenshots and axe
attachments are in `client/test-results/`. CI runs this suite independently of
backend Docker Compose. See `docs/accessibility.md` for verification limits.

### Guest-flow E2E and performance

From the repository root, run `npm run test:e2e` after installing Docker Compose
and Playwright Chromium (`npx playwright install chromium`). The command creates
an isolated, disposable Compose project with its own database and free loopback
ports, runs all E2E specs, then removes only that project's containers and volume.
It does not use the development database. It reuses existing local backend images
when available; run `E2E_REBUILD=1 npm run test:e2e` after backend code changes
to rebuild them. To run one spec, append its name, for
example `npm run test:e2e -- guest-flow.spec.js`. If `E2E_DATABASE_URL` is set,
the command uses the supplied stack instead, as in CI and the dedicated
system-setup guide. Playwright starts a separate Vite server on port 4174 and creates a
unique showtime fixture. It finds the movie, selects a seat, books and pays as a
guest through the UI, then uses the displayed booking code to look up and cancel
the ticket. It checks wrong-phone rejection and seat release, then removes the
fixture. It uses the real API and PostgreSQL, without intercepted responses.

After `npm run build -w client`, run `npm run perf:budget -w client` to check the
250 KiB gzip budget for initial JS/CSS. The reports page loads Recharts only
when a report has chart data, so an empty report no longer downloads the chart
library. This budget check does not replace a Lighthouse desktop audit.
To audit the production build, serve it with
`npm run preview -w client -- --host 127.0.0.1 --port 4175 --strictPort`, then
run `npm exec --yes --package=lighthouse -- lighthouse http://127.0.0.1:4175/ --preset=desktop --only-categories=performance --chrome-flags='--headless --no-sandbox --disable-gpu' --output=html --output-path=/tmp/cinema-lighthouse-home.html`.
Keep the API running so the home page loads real movie and cinema data.
