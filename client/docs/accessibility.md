# Customer foundation accessibility

Scope: `/`, `/movies`, `/movies/example`, and the wildcard not-found route.
No booking forms, seat selection or successful mutations exist in this milestone.

## Design decisions

- Vietnamese content, one page heading and semantic header/nav/main/footer.
- Persistent visible navigation, including on phones; no unnecessary menu dialog.
- Default buttons and nav links have 44px targets; large buttons have 48px targets.
- Active links have both a bottom border and a color change.
- The skip link is first in keyboard order; route navigation focuses main content.
- Empty views have descriptive copy and a working return action.
- Route errors omit internal exception messages and offer reload/home recovery.
- Skeletons are decorative; a status announces loading. No artificial loading delays.
- Decorative auditorium is aria-hidden and never represents live seat availability.
- Shared CSS disables motion when `prefers-reduced-motion: reduce` is set.

## Checks requiring human review

- [ ] Screen reader testing with NVDA/Firefox or VoiceOver/Safari.
- [ ] Physical touch-device testing.
- [ ] Browser 200% zoom (320px viewport reflow is covered automatically).
- [ ] Full manual WCAG audit; automated axe results do not establish conformance.

## Changed files in the UI refinement

- `src/index.css`: semantic palette, decorative auditorium, reduced motion.
- `src/layouts/customer-layout.jsx`: navigation, focus, footer, mobile spacing.
- `src/pages/home.jsx`, `movies.jsx`, `movie-detail.jsx`, `not-found.jsx`: hierarchy,
  copy, illustration, shared controls and empty states.
- `src/components/common/loading-page.jsx`, `route-error.jsx`: loading and recovery UI.
- `src/components/ui/button.jsx`, `empty.jsx`, `skeleton.jsx`: shared primitives.
- `playwright.config.js`, `tests/a11y/customer.spec.js`: browser and axe checks.
- `vite.config.js`: keep browser specs separate from Vitest.
- `package.json`, root `package-lock.json`: browser test tooling and scripts.
- `README.md`, `docs/accessibility.md`, `docs/a11y-baseline.json`: usage and evidence.
- Root `.github/workflows/ci.yml`: independent client accessibility job.

Existing user edits to `.gitignore` and repository guidance were left intact.

## Verification on 2026-12-03

- 21 Vitest tests passed.
- 14 Chromium Playwright tests passed, including all four routes at each target width.
- Axe reported zero violations for the selected WCAG A/AA tags (baseline JSON attached).
- Keyboard skip link, Enter navigation, active link and main-content focus passed.
- 320px reflow and reduced-motion checks passed after fixing auditorium overflow.
- Desktop/mobile home and mobile movie-list screenshots were visually inspected.
- Build and bundle secret scan passed. Main JS: 124.86 KB gzip; CSS: 6.84 KB gzip.
- Lint passed with the existing Fast Refresh warning for `buttonVariants` export.
- Lighthouse was not measured; a passing bundle size is not a Lighthouse score.

## Admin genre management (2026-12-20)

- [x] Playwright checked create, edit, delete confirmation, referenced-genre error, search and keyboard activation.
- [x] Axe found no WCAG A/AA violations at 360, 768 and 1280 px; no horizontal page overflow was detected.
- [ ] Manually test the page with a screen reader and keyboard only.
- [ ] Check 200% browser zoom and a physical touch device.
