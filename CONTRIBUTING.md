# Contributing to AliOS

Thanks for helping. This guide explains how to get set up, what the code expects, and what happens to your pull request.

By taking part you agree to the [Code of Conduct](CODE_OF_CONDUCT.md).

## Ways to help

- **Report a bug** with the [bug form](https://github.com/abdelali-01/AliOS/issues/new?template=bug.yml). Steps to reproduce help most.
- **Suggest a feature** with the [feature form](https://github.com/abdelali-01/AliOS/issues/new?template=feature.yml). Start from the problem you have, not the solution.
- **Pick up an issue** labelled [`good first issue`](https://github.com/abdelali-01/AliOS/labels/good%20first%20issue) or [`help wanted`](https://github.com/abdelali-01/AliOS/labels/help%20wanted).
- **Improve the docs**, or answer questions in [Discussions](https://github.com/abdelali-01/AliOS/discussions).

Found a security problem? Don't open an issue. Follow [SECURITY.md](SECURITY.md).

## Before you write code

For anything bigger than a small fix, **open an issue first** (or comment on an existing one) and wait for the `accepted` label. This way nobody spends a weekend on something that doesn't fit. A pull request for a feature that wasn't discussed may be closed, however good the code is.

To claim an issue, comment that you're on it. If there's no update in 14 days, someone else may take it.

## Setting up

You need **Node.js 24** and nothing else: without `DATABASE_URL`, AliOS uses an embedded Postgres (PGlite) stored in `.data/`.

```bash
npm install
cp .env.example .env.local      # fill in SESSION_PASSWORD and APP_ENCRYPTION_KEY
npm run dev                     # http://localhost:3000
```

For a workspace full of sample data, use the demo, which runs on port 3310:

```bash
npm run demo:seed   # once; sign-in details in .data/demo-account.txt
npm run demo:dev    # live reload
npm run demo:code   # the demo account's current two-factor code
```

Without a `.env.local`, the seed makes throwaway secrets for the demo and keeps them in `.data/demo.env`.

PGlite allows one process at a time, so stop the demo before seeding again. Delete `.data/` to start over.

**Never point your local copy at a real database you care about.** Tests use their own in-memory PGlite.

### Commands

| Command | What it does |
|---|---|
| `npm run lint` | ESLint, including the rule against untranslated UI text |
| `npm run typecheck` | `next typegen && tsc --noEmit` (plain `tsc` fails on a fresh checkout) |
| `npm test` | All tests, on an in-memory PGlite |
| `npm run build` | Production build |
| `npm run db:generate` | Writes a migration to `drizzle/` after you edit `lib/db/schema.ts` |

## The rules the code keeps

AliOS is multi-tenant: many workspaces share one database. Most of these rules exist so one workspace can never see another's data, and CI checks them.

### Workspace scoping

- Pages and server actions get their scope from `requireWorkspace()` (`lib/auth.ts`). JSON routes use `currentScopeOrNull()`, and token routes use `verifyApiToken(...).scope`.
- Data functions take `scope: TenantScope`, open the database with `db(scope)`, and filter every select, update and delete with `eq(table.workspaceId, scope.workspaceId)`.
- Inserts set `workspaceId: scope.workspaceId, ownerId: scope.userId`.
- An unscoped query needs a `// scoped: <why it's safe>` comment above it. `lib/db/scoping.test.ts` fails without one.
- A new kind of record or a new way in (route, MCP tool, file) gets a case in `lib/isolation.test.ts`.

Details: [docs/tenancy.md](docs/tenancy.md).

### Database

- The schema is in `lib/db/schema.ts`. After changing it, run `npm run db:generate` and commit the new migration.
- **Never edit a migration that's already in `main`.** Add a new one.
- Every new table goes in `lib/db/tenancy.ts`. A workspace table needs `workspaceRef()` and an index that starts with `workspace_id`.
- A migration that updates rows in workspace tables starts with `SET LOCAL app.bypass_rls = 'on';`.

### UI text goes through `t()`

- All UI text lives in `lib/i18n/en.ts` and is read with `t("area.key", { vars })`. Keys are typed, so a wrong key fails `typecheck`.
- New screens use only `t()`. Add the file to `TRANSLATED` in `eslint.config.mjs`, and lint will then reject literal text in its JSX.

### UI follows the UX rules

Every page follows [docs/ux-rules.md](docs/ux-rules.md): the same words, header, lists, add and delete flows, feedback and badges. Read it before changing UI. If you need something new, propose a rule in your PR.

### Business logic lives in `lib/ops/`

The app's server actions and the AI tools (`lib/mcp/tools/`) both call the same operations in `lib/ops/`. Put the logic there, not in a page or a tool, so both paths behave the same.

### Hosted and self-hosted

The same code runs the paid hosted service and people's own servers. `selfHosted()` (`lib/edition.ts`) is true when `BILLING_MODE` is unset: then there's no trial, no plan limit and no lock, and the plan, referral and commission pages are hidden. Anything that only makes sense where AliOS is sold (prices, upgrades, trials, referrals, feedback to the service) must check it, at request time (never in code that runs during the build). Test hosted rules with `process.env.BILLING_MODE ??= "free"`; `lib/edition.test.ts` covers the self-hosted side.

### Tests

New test files must be added to the `test` script in `package.json`, or they won't run.

### Dependencies

Ask in the issue before adding a dependency. Fewer moving parts are easier to keep safe.

## Pull requests

1. Fork, and branch from `main`.
2. Keep the PR to one change. Two small PRs are reviewed faster than one big one.
3. Title it like a commit: `feat: recurring invoices`, `fix: pipeline drag on Safari`, `docs: self-hosting backups`.
4. Fill in the template, and add before/after screenshots for any UI change, light and dark.
5. Run `npm run lint && npm run typecheck && npm test && npm run build` locally. CI runs the same.

### The CLA

On your first pull request, a bot asks you to sign the [Contributor License Agreement](CLA.md) by posting a comment. You do this once. The CLA lets the project keep offering AliOS under AGPL and as a hosted service. You keep the copyright on your work.

### What happens next

- A maintainer replies within **7 days**, often sooner.
- Reviews ask for changes when something breaks a rule above, or could be simpler. That's normal, not a rejection.
- Once approved and green, the PR is **squash-merged**, and your title becomes the commit message and the line in the release notes.
- A PR waiting on the author for 30 days is closed, and you can reopen it any time.

How the maintainer triages, reviews and decides is written down in [docs/maintaining.md](docs/maintaining.md).

## Using AI to contribute

You're welcome to use Claude, Copilot or any other assistant. [CLAUDE.md](CLAUDE.md) and [AGENTS.md](AGENTS.md) give agents the house rules. You are still the author: you must understand every line you submit, and have run it. PRs that look generated and untested are closed.

## Releases

`main` is always deployable. Versions are tagged `v0.x.y`, with release notes generated from merged PR titles. The hosted version runs tagged releases.

## Questions

Ask in [Discussions](https://github.com/abdelali-01/AliOS/discussions). No question is too small.
