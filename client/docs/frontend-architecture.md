# Frontend architecture and CSR/SSR assessment

This section documents the implemented frontend as of 25 December 2026. It describes the current code rather than a
proposed framework migration. The runnable module guide is the
[client README](../README.md).

## Implemented architecture

The customer and admin interfaces form one React 19 single-page application
(SPA) built by Vite. The browser receives [an HTML shell](../index.html) with an
empty `#root`; [main.jsx](../src/main.jsx) uses `createRoot` to render
[App.jsx](../src/App.jsx). App installs the Query, authentication and router
providers. [React Router route objects](../src/app/routes.jsx) split customer
and admin layouts and load page modules lazily. A production static host must
serve the SPA shell for non-API routes on direct visits.

| Concern       | Current owner and behavior                                                                                                                                                                                             |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Navigation    | [Browser router](../src/app/router.js), lazy route modules, shared layouts and route error/loading states                                                                                                              |
| Server data   | [TanStack Query client](../src/lib/query-client.js) caches REST responses; pages use stable query keys and show loading, empty and error states                                                                        |
| HTTP boundary | [JSON API wrapper](../src/lib/api-client.js) calls Core under `/api`, forwards abort signals and optional bearer tokens, and rejects invalid paths                                                                     |
| Client state  | URL parameters hold search/filter state; [AuthProvider](../src/auth/auth-provider.jsx) keeps the access token in memory; the [booking reducer](../src/features/booking/booking-provider.jsx) holds checkout selections |
| Presentation  | Tailwind CSS 4, shadcn/ui components, Vietnamese text, VND and `Asia/Ho_Chi_Minh` formatting                                                                                                                           |

```mermaid
flowchart LR
    Browser[Browser: React SPA] -->|GET HTML, JS, CSS| Host[Static host or Vite]
    Browser -->|JSON REST requests| Core[Core API]
    Core --> CoreDB[(PostgreSQL)]
    Browser -->|Checkout redirect| Payment[Mock Payment]
    Payment -->|Signed webhook| Core
    Core -->|Ticket email| Notification[Notification]
    Browser -->|GET movie share URL| Share[Core-rendered HTML page]
```

For example, the movie list keeps filters in the URL, requests `/api/movies`,
and renders API results. The seat page asks Core to hold selected seats; a
selection is not a reservation until Core confirms the hold. The checkout page
posts the hold, customer and combo selections to `POST /api/bookings`, then
redirects to the mock payment URL returned by Core. Payment success is applied
through the webhook; the browser return page is only a status display, not the
source of truth for ticket issuance. Guest lookup and cancellation call Core
again rather than relying on the checkout's local state.

The public movie share URL is a separate boundary. Core's
[movie-catalog router](../../services/api/src/movie-catalog/router.js) returns
HTML produced by [renderMovieSharePage](../../services/api/src/movie-catalog/share-page.js),
including title, description and Open Graph metadata. It escapes movie text and
sets a restrictive Content Security Policy. This is **server-generated HTML**,
but it is **not React SSR**: the page is not rendered with `react-dom/server`
and the client never hydrates it. Its links open the interactive SPA.

## CSR and SSR comparison

CSR (client-side rendering) builds the page in the browser after JavaScript
loads. React SSR renders React components to HTML on the server and then
hydrates that HTML in the browser for interactivity. The implemented share page
uses server-side HTML templating, which meets its metadata goal without turning
the SPA into a React SSR application.

| Criterion                  | Current CSR SPA                                                                                    | React SSR alternative                                                                                            |
| -------------------------- | -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Initial response           | Reusable HTML shell; movie and booking content appears after JS and API requests                   | Route-specific HTML can contain initial content before client JS runs                                            |
| Interaction                | React runs after the entry bundle loads; later navigation stays in the SPA                         | Server HTML is visible first, but interactive controls still wait for hydration and their JS                     |
| Search and social previews | JavaScript-aware search engines may render content, but initial HTML lacks movie-specific metadata | Route-specific HTML and metadata are available in the response; this is why the separate share page exists       |
| Hosting                    | Static SPA host plus Core REST API and a rewrite rule                                              | Server rendering runtime, server/client builds, hydration and deployment coordination                            |
| Private data               | Browser requests Core with its current session; Core enforces authorization                        | Server rendering would also need secure session-aware data loading and cache controls                            |
| Performance                | Depends on bundle size, caching, network and API latency                                           | Can improve early content visibility, but adds server work and hydration; neither strategy is universally faster |

The current choice is CSR for the interactive booking and administration UI,
with a narrow server-rendered share page for public movie previews. This keeps
the existing React/Vite stack and REST service boundaries. A future move to
full React SSR would require a server entry, server-rendered route data,
`hydrateRoot` on the client, and explicit handling of authentication, caching
and deployment. It should be justified by measured user or discovery needs,
not by assuming SSR is automatically faster or necessary for every page.

## Verification and limitations

The initial JS/CSS bundle budget is 250 KiB gzip. On 25 December 2026,
`npm run perf:budget -w client` measured **141.6 KiB gzip**. A Lighthouse
desktop audit of the local production build at `http://127.0.0.1:4175/`, with
Core available, scored **99/100 Performance** (FCP 0.2 s, LCP 1.0 s, CLS 0).
These are local desktop measurements, not a production or mobile guarantee.
The [client README](../README.md#guest-flow-e2e-and-performance) contains the
reproduction commands; the raw Lighthouse HTML/JSON files are kept with the
project's external evidence, not in this repository.

The report compares rendering architectures; it does not claim that the share
page is a fully hydrated SSR movie-detail route, that all crawlers execute
JavaScript, or that Lighthouse alone proves real-user performance. The SPA's
direct URL rewrite and `/api` routing still need to be configured on its
deployment host.

## References

- [React: `createRoot` and when to use `hydrateRoot`](https://react.dev/reference/react-dom/client/createRoot)
- [Vite: server-side rendering and pre-rendering](https://vite.dev/guide/ssr)
- [React Router: Data Mode client rendering and lazy routes](https://reactrouter.com/start/data/custom)
- [Google Search Central: JavaScript SEO basics](https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics)
