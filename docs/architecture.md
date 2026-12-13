# Architecture

A map of the code for contributors. For the rules the code must keep, see [CONTRIBUTING.md](../CONTRIBUTING.md).

## The shape

```
Browser ──► Next.js (app router, server components, server actions)
               │                         │
               ▼                         ▼
         app/actions/*             app/api/mcp  ◄── Claude, ChatGPT (OAuth or token)
               │                         │
               └──────► lib/ops/* ◄──────┘     one set of operations for both
                           │
                           ▼
                 lib/db (Drizzle) ──► Postgres (Neon, any Postgres, or embedded PGlite)
                                      row-level security per workspace
```

One server process does everything. There's no separate API service, queue or cache. Background work runs from `/api/cron/rules`, which any scheduler calls.

## Where things live

| Path | What's there |
|---|---|
| `app/(app)` | The signed-in app: Today, Pipeline, Clients, Projects, Money, Documents, Plan, Focus, Content, Vault, Inbox, Settings |
| `app/(auth)` | Sign-up, sign-in, two-factor, passkeys, password reset |
| `app/(onboarding)` | First-run setup |
| `app/(print)` | Print-ready proposals, contracts and invoices ("Save as PDF") |
| `app/(admin)` | The platform admin console: see [admin-console.md](admin-console.md) |
| `app/actions` | Server actions. Each one checks the session again. |
| `app/api` | JSON routes, the MCP endpoint, OAuth for AI connectors, cron, billing webhooks |
| `lib/ops` | Operations shared by server actions and MCP tools |
| `lib/mcp/tools` | The MCP tools the AI assistants see, by area |
| `lib/data*.ts` | Shared read queries |
| `lib/db` | Drizzle schema (`schema.ts`), the connection (`index.ts`), tenancy registry (`tenancy.ts`) |
| `drizzle/` | SQL migrations, starting at `0000_baseline.sql` |
| `lib/auth.ts` | `requireWorkspace()`, `requireUser()`, session handling |
| `lib/crypto.ts` | Password hashing and AES-256-GCM encryption |
| `lib/rules` | The rules engine behind project automation |
| `lib/i18n` | UI text (`en.ts`) and the typed `t()` function |
| `lib/buddy` | Oli, the mascot: moods, scenes and thoughts |
| `components/` | Shared UI. `components/ui` holds the building blocks. |
| `scripts/` | Demo seeding, admin grants, account recovery, MCP smoke test |

## Requests and scope

Every request that touches data resolves a **scope**: the user, their current workspace and their role in it.

- Pages and actions: `requireWorkspace()` → `{ user, workspace, scope }`
- JSON routes: `currentScopeOrNull()`
- Token and MCP routes: `verifyApiToken(...).scope`

Data functions take that scope and open the database with `db(scope)`. That sets the workspace for Postgres row-level security, so a query that forgets its `workspaceId` filter still returns nothing from other workspaces. Both layers are tested: `lib/db/scoping.test.ts` looks for unscoped queries, and `lib/isolation.test.ts` tries to cross workspaces in every way.

Full design: [tenancy.md](tenancy.md).

## AI assistants

`/api/mcp` is a Model Context Protocol server. Assistants connect with OAuth (claude.ai, ChatGPT) or a personal token (Claude Desktop, Claude Code). Each connection has scopes (`read`, `write`, `delete`), and only the tools those scopes allow are listed. Every change an assistant makes is recorded in `ai_changes`, where it can be undone. The vault is never exposed, and money is read-only.

Setup: [ai-assistants.md](ai-assistants.md).

## Hosted and self-hosted

`lib/edition.ts` tells the two apart: with `BILLING_MODE` unset, AliOS is self-hosted. `planState()` then reads every workspace as active with no end date, `subscriptionLimits()` returns no limit, the database skips its lock check, and the plan, referral and commission pages, Oli's selling prompts and the trial emails are switched off. The hosted service sets `BILLING_MODE` and keeps all of them.

## Local database

Without `DATABASE_URL`, `lib/db/index.ts` starts an embedded PGlite in `.data/pglite` and applies pending migrations when it loads. Tests use `PGLITE_DIR=memory://` for a throwaway database. PGlite allows one process at a time.
