# AliOS

The open-source workspace for freelancers and small studios: a multi-tenant Next.js 16 app on Postgres (any Postgres in production, embedded PGlite locally). Licensed AGPL-3.0. Human contributors start at `CONTRIBUTING.md`; this file gives coding agents the same rules.

Also read `AGENTS.md`: this Next.js version differs from what you may know, and its docs ship in `node_modules/next/dist/docs/`.

## Hard rules

- **No real secrets in the repo.** `.env*` is git-ignored. Only `.env.example` (placeholders and comments) is committed. When a command needs a key, pass it in that command's environment, never in a file.
- **Never run tests or experiments against a real database.** Tests use an in-memory PGlite; the browser demo uses the embedded database in `.data/`. Leave `DATABASE_URL` alone.
- **Don't commit or push** unless the person you're working for asks you to.

## Commands

```bash
npm install
npm run dev          # :3000, uses DATABASE_URL from .env.local, or PGlite in .data/ if it's unset
npm run lint         # eslint, including the translation rule below
npm run typecheck    # next typegen && tsc --noEmit (bare tsc fails on a fresh checkout)
npm test             # node:test through tsx, on an in-memory PGlite; new test files must be added to the list in package.json
npm run build

npm run db:generate  # after editing lib/db/schema.ts: writes a migration to drizzle/
npm run db:migrate   # applies migrations to DATABASE_URL
```

CI (`.github/workflows/ci.yml`) runs lint, typecheck, tests and build on every push and pull request. Run all four before you hand work over.

## Testing in the browser: the demo on :3310

```bash
npm run demo:seed               # once; sign-in details go to .data/demo-account.txt
npm run build && npm run demo   # http://localhost:3310
npm run demo:dev                # same, with live reload
npm run demo:code               # the demo account's current two-factor code
```

Without a key in the shell or `.env.local`, the seed makes throwaway secrets and keeps them in `.data/demo.env`, which the demo commands load.

The demo always uses the embedded database in `.data/`, whatever `DATABASE_URL` says, and has its own sign-in cookie.

PGlite allows one process at a time: stop the demo before seeding. Delete `.data/` to start over. Data is encrypted with the key used when seeding, so keep that key for the demo's lifetime.

Migrations: PGlite applies new migration files when `lib/db/index.ts` is loaded. If a running `demo:dev` doesn't pick up a new migration, make a real edit to `lib/db/index.ts` (touching it isn't enough) so the module reloads.

## Database

- The schema lives in `lib/db/schema.ts` (Drizzle).
- Migrations live in `drizzle/`, and history starts at `0000_baseline.sql`. Never edit a migration that has been applied. Change the schema and run `npm run db:generate`.
- Tenancy is designed in `docs/tenancy.md`: workspaces, which table belongs to which level, how the session carries the workspace, and RLS. Every new table goes in `lib/db/tenancy.ts`; `lib/db/tenancy.test.ts` fails otherwise. A new workspace table needs `workspaceRef()` and an index starting with `workspace_id`.

### Workspace scoping (never skip)

- **Getting the scope:** pages and actions call `requireWorkspace()` from `lib/auth.ts`, which returns `{ user, workspace, scope }`. JSON routes use `currentScopeOrNull()`, and token routes use `verifyApiToken(...).scope`. `requireUser()` is only for account-level things (password, passkeys, sessions).
- **Data functions:**
  - Take `scope: TenantScope` (from `lib/scope.ts`).
  - Open the database with `db(scope)`.
  - Filter every select, update and delete with `eq(table.workspaceId, scope.workspaceId)`.
  - Insert `workspaceId: scope.workspaceId, ownerId: scope.userId`.
  - Member tables (tokens, notifications, check-ins, reviews, focus waits) also filter `ownerId = scope.userId`.
- **Exceptions:** `db("system")` and an unscoped statement are only allowed with a `// scoped: <why it's safe>` comment above the function or statement. Examples: clean-up jobs, or looking something up by its own secret hash.
- **Enforcement:** `lib/db/scoping.test.ts` fails CI on any unscoped query. Row-level security returns nothing to a query without the workspace setting, locally too. `lib/isolation.test.ts` tries every way across workspaces; extend it when you add a new kind of record or a new way in (route, tool, file).
- **Migrations:** a migration that updates rows in workspace tables must start with `SET LOCAL app.bypass_rls = 'on';`.
- **Roles:** money and the vault are for owners and admins, enforced by RLS through `scope.role` (docs/tenancy.md). A new money-like table belongs in migration 0007's list, with a test in `lib/roles.test.ts`.
- **Shared parts:**
  - Activity entries take the actor (`logActivity(..., scope.userId)`; `null` only for the rules engine).
  - Assignable items show `<Assignee id=…/>`, and are assigned with `<AssigneePicker/>` (components/members.tsx).

## Hosted and self-hosted

The same code runs the paid hosted service and people's own servers. `selfHosted()` (`lib/edition.ts`) is true when `BILLING_MODE` is unset: then there's no trial, no plan limit and no lock, and the plan, referral and commission pages are hidden. Anything that only makes sense where AliOS is sold (prices, upgrades, trials, referrals, feedback to the service) must check it, at request time (never in code that runs during the build). Test hosted rules with `process.env.BILLING_MODE ??= "free"`; `lib/edition.test.ts` covers the self-hosted side.

## UI text: always through t()

- All UI text lives in `lib/i18n/en.ts` and is read with `t("area.key", { vars })` from `@/lib/i18n`.
- Keys are typed, so a wrong key fails `npm run typecheck`.
- New screens use only `t()`. Add each new screen's file to `TRANSLATED` in `eslint.config.mjs`; lint then rejects literal text in its JSX.
- When you substantially edit an older screen, move its text over and add it to the list too.

## UI rules

Every page follows `docs/ux-rules.md`: the same words, header, lists, add and delete flows, feedback and badges. Read it before changing UI, and add a rule there before doing something new.

The admin console (`/admin`) also follows `docs/admin-console.md`: its shell, page anatomy, KPI definitions, the reason gate for workspace data, and how admin changes are logged.

## Where things live

See `docs/architecture.md` for the full map. In short:

- `app/(auth)`: setup, sign-in, two-factor.
- `app/(app)`: the signed-in app. Server actions are in `app/actions` (each re-checks the session).
- `app/(print)`: print-ready documents.
- `lib/ops/*`: operations shared by the app and the MCP tools (`lib/mcp/tools/*`). Shared queries are in `lib/data*.ts`.
- `lib/crypto.ts`: password hashing and AES-256-GCM. `APP_ENCRYPTION_KEY` must never change once data exists.
- `.env.example` lists every variable with what it's for.
