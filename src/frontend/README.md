# CareerConnect frontend

This React application uses [Vite+](https://viteplus.dev/) 1.8.0 for the Vite
server and build, Oxlint linting, Oxfmt formatting, and Vitest unit testing.
Use Node 26.13.1 (pinned in `.node-version`) and npm 12.2.3 (recorded in
`package.json`).

Vite+ 1.8.0 bundles Vite core `8.3.8001` and Vitest `5.1.1`. When upgrading
Vite+, update the npm `vite` alias and `vitest` override to match. Pin
`@vitest/coverage-v8` to the same version as Vitest; it requires an exact match.

## Install and develop

From this directory, install the lockfile exactly with:

```sh
npm ci
```

Use these Vite+ commands during development:

```sh
vp dev                 # start the Vite development server
vp build               # create a production build
vp preview             # preview the production build
vp lint                # run Oxlint through Vite+
vp fmt                 # format with Oxfmt through Vite+
vp fmt --check         # verify formatting without writing files
vp test --run          # run unit tests (Vitest-compatible)
vp test watch          # run tests in watch mode
vp test --run --coverage
vp check               # format, lint, and type checks
```

The equivalent npm scripts (`npm run build`, `npm run lint`, `npm test`, and
so on) use the project-local `vp` binary. Vitest discovers `*.test.*` and
`*.spec.*` files outside `e2e/` and `e2e-live/`.

## TypeScript migration

Source files under `src/` are TypeScript or TSX and JavaScript loading is
disabled in `tsconfig.json`. Run `npm run typecheck` for the strict TypeScript
7 compiler pass. API models, clients, page components, shared components,
utilities, and tests use explicit TypeScript types with `noImplicitAny` and
`strictNullChecks` enabled.

## Runtime schemas

Zod schemas live in `src/api/schemas.ts`. Use them at external boundaries:
`apiRequest` requires a response schema for JSON payloads, and form components
parse user input before making API calls. Prefer `z.infer` or schema-compatible
domain types over unchecked casts. Add endpoint-specific schemas when response
shapes differ, and surface parse failures through the existing error UI.

## Frontend architecture

`App.tsx` owns authentication state and route composition. URL parsing lives in
`src/routes.ts`, where route variants are represented as a discriminated union
before pages receive them. Page components compose feature sections and keep
their markup close to the user flow; reusable cards and rows live beside them
in `components/` and expose callbacks instead of owning page navigation.

Async loading that needs cancellation or stale-response protection uses the
generic `useAsyncResource` hook in `src/hooks/`. Feature hooks such as
`useCandidateJobMetadata` combine related API requests while keeping transport
details in the API modules. New hooks should accept a loader and return an
explicit loading/success/error contract, and should never update state after an
abort or unmount.

API modules are grouped by feature under `src/api/`, while shared domain types
and schemas remain in `types.ts` and `schemas.ts`. Components should call those
feature APIs rather than issuing fetch requests directly. Preserve stable
accessibility labels and test selectors when extracting markup.

## shadcn/ui foundation

The frontend uses shadcn/ui with the Base UI primitive library, the Nova style,
Lucide icons, and Tailwind v4. Configuration lives in `components.json`.
Generated primitives live in `src/components/ui/` and are imported through
the `@/components/ui/*` alias. Shared class merging is provided by
`@/lib/utils`.

Use the generated primitives before adding bespoke controls. Prefer semantic
tokens such as `bg-background`, `text-muted-foreground`, and `border-border`
over raw color utilities. Compose forms from shadcn field primitives as they
are migrated, keep dialog titles accessible, and preserve existing ARIA labels
and test selectors.

## Browser E2E compatibility

Playwright browser tests remain a separate tool because Vite+ does not replace
the Playwright runner. If the Playwright suite is enabled for a checkout,
install its browser with `vp exec playwright install --with-deps chromium` and
run it with `vp exec playwright test`. The Vite+ build, lint, format, and unit
test commands do not install or invoke Playwright.

`npm run e2e` uses a disposable database and mock AI. For the separate
seeded checks against the public beta deployment, see the
[synthetic data and acceptance test runbook](../../deploy/demo-data.md).
