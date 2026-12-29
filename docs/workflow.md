# Team workflow

This describes how the five members planned, built, reviewed and shipped StarReel.

## Planning

1. The specification was split into modules (identity, catalog, cinemas and pricing, booking and seat holds, payment, notification, reports, deployment) and each module had one owner.
2. Work was broken into tasks of a few hours each on the team task board, with the owner, expected output and deadline.
3. Shared contracts were agreed first: database schemas, HTTP endpoints and the zod schemas in `packages/shared`. This let frontend and backend work proceed in parallel.

## Branches

| Branch | Purpose |
| --- | --- |
| `main` | Production. Every merge is deployed to the VPS by CD. |
| `dev` | Integration branch. Every feature is merged here first. |
| `feature/<topic>` | New functionality, e.g. `feature/auth-refresh-token` |
| `fix/<topic>` | Bug fixes, e.g. `fix/prod-google-client-id` |
| `test/<topic>`, `docs/<topic>` | Test-only or documentation-only work |

Rules:

- One branch per task, created from the latest `dev`.
- Nobody pushes directly to `dev` or `main`; changes arrive through Pull Requests.
- `dev` is merged into `main` through a release Pull Request when the integrated build is stable.
- A branch that falls behind `dev` is updated by merging `dev` into it and resolving conflicts on the branch, never on `dev`.

## Commits

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/) in English:

```
feat(api): add forgot and reset password endpoints
fix(client): keep the session after an admin role change
test(api): cover refresh token reuse detection
docs: document the password reset flow
```

Common types are `feat`, `fix`, `test`, `docs`, `chore`, `ci` and `refactor`. The scope is the workspace or module (`api`, `client`, `payment`, `notification`, `shared`). Each commit should build and contain one logical change. Secrets are never committed; only `.env.example` files are.

## Pull Requests

1. Open the Pull Request into `dev` with a description of what changed, how it was tested, and any new environment variables or migrations.
2. CI must pass.
3. At least one other member reviews and approves. The reviewer checks behaviour against the specification, error handling, security (authorization, input validation, secrets) and tests.
4. The author addresses comments with new commits, then the Pull Request is merged with a merge commit so the task history stays visible.

## Continuous integration and delivery

CI (`.github/workflows/ci.yml`) runs on every Pull Request and push to `dev` and `main`:

| Job | Checks |
| --- | --- |
| Lint & Build | ESLint, production build of every workspace, client bundle size budget |
| Test | Unit, integration (real PostgreSQL) and component tests; Core API coverage threshold |
| Security Audit | `npm audit`, secret scan of the Git history and the built client bundle |
| E2E | Playwright flows against the full Docker Compose stack |
| Client a11y | Automated accessibility checks of the main pages |

CD (`.github/workflows/cd.yml`) starts after CI succeeds on a push to `main`. It connects to the VPS over SSH with a key that is restricted to `scripts/deploy.sh`, which pulls `main`, rebuilds the containers and checks the health endpoints. A CI failure on `main` skips the deployment. See [deployment](deployment.md).

## Definition of done

A task is done when:

- its Pull Request is merged into `dev` with CI green;
- tests cover the main success and error cases;
- user-facing text is in Vietnamese and works on mobile and desktop;
- documentation (module README, API docs, environment variables) is updated.
