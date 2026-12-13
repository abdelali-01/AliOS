# Tenancy design (P2.1)

**Status: approved by Ali (2026-11-24), built in P2.2–P2.9.** Where the build differs from the first draft, the note says so.

## The model

- **Workspace:** the tenant. All business data belongs to exactly one workspace.
- **Kinds:** every user gets a `personal` workspace at sign-up. `team` workspaces come in P3.
- **Account:** one account per email address, which can belong to many workspaces. `users.email` stays globally unique.
- **Memberships:** link a user to a workspace with a role: `owner`, `admin` or `member`. P2 only uses `owner`; P3 adds invites and the other roles.

New tables (P2.3):

| Table | Columns |
|---|---|
| `workspaces` | id, name, kind (`personal` or `team`), created_by → users, created_at |
| `memberships` | workspace_id → workspaces, user_id → users, role, created_at. Primary key (workspace_id, user_id), plus an index on user_id. |

## Every table, by level

The list is code: `lib/db/tenancy.ts`. `lib/db/tenancy.test.ts` is **the schema check** that P2.4 must pass. It fails if any table is unclassified, or if a workspace or member table lacks a `workspace_id` that is not null, references `workspaces` and has an index starting with it.

| Level | Meaning | Tables |
|---|---|---|
| **User** (5) | A person's sign-in and security. Same in every workspace. No workspace_id. | users, auth_sessions, auth_events, passkeys, recovery_codes |
| **Platform** (2, more later) | The service itself. No workspace_id. | oauth_clients (OAuth dynamic registration), auth_throttle (sign-in limits by IP or email). Later: Library items (P6). Plans are config in `lib/plans.ts`; `subscriptions` is user-level (see "Who pays"). |
| **Member** (6) | In one workspace, but private to one person there. workspace_id + owner_id (the member; the draft said user_id, but drizzle-kit can only rename a column interactively, so the existing owner_id kept that role). | api_tokens, oauth_codes (a token acts as one person in one workspace), notifications (per recipient), checkins and reviews (energy, mood, weekly wins and misses), focus_waits |
| **Workspace** (44) | Business data, shared by the workspace. workspace_id. | activities, ai_changes, attachments, clients, content_ctas, content_hooks, content_pieces, content_resources, content_signals, content_stat_snapshots, content_stats, content_templates, content_wins_findings, content_wins_snapshots, custom_fields, deals, decisions, document_versions, documents, expenses, follow_ups, goals, invoices, meetings, milestones, payments, pipeline_stages, process_templates, project_activity, project_revenue, project_rules, project_stages, projects, retainers, rule_runs, script_versions, tasks, template_stage_tasks, template_stages, templates, time_entries, vault_items, vault_log, work_types |
| **Split** (1) | Divided in P2.7. | settings (see below) |

**Added by the admin console work (P7.7 to P7.11)**, each listed in `lib/db/tenancy.ts`:
- User: `referral_codes`, `referrals` (a person's link, and who signed up through it).
- Platform: `offers`, `promo_codes`, `commissions` (by payment, no workspace_id), `platform_invites`, `platform_settings`.
- Member: `activity_days` (one person's active minutes per workspace and day; RLS like any workspace table; written by the service so locked workspaces still count).
- Workspace: `offer_redemptions` (the offers a workspace received). Read-only to the workspace: policies `workspace_read` (SELECT) and `billing_write` (service only).
- User: `subscriptions` (one per person, migration 0033). Same two policies: inside a workspace you read the row of the person it's billed to, and only the service writes.

## Who pays (Ali, 2026-11-29)

- **A plan belongs to a person, not a workspace.** `subscriptions` has one row per user, made by a trigger on `users` (a Solo trial: 30 days for the waitlist, else 7).
- **Every workspace is billed to someone:** `workspaces.billed_to`, set to `created_by` by a trigger unless given. A personal workspace is billed to its owner; a team to the Team subscriber who created it.
- **Team = Personal + one team, one plan.** Buying Team (`createPaidTeamWorkspace`) moves the buyer's own row to Team; it covers their personal workspace and the team. One live team per person (`ownTeamOf`); being a member of other people's teams is free.
- **An invited member** has no plan to buy: their personal workspace runs on the seat of the paid team they're in (`lib/coverage.ts`). When the seat ends they get 7 days on their own row to choose Solo or Pro.
- **Only the payer changes the plan** (`changePlan`), from Personal for Solo/Pro, from the team for Team and its seats.
- `planState()` (`lib/subscriptions.ts`) is the one reading of it in the app; `workspace_locked()` (migration 0033) is the same rule in the database.
- `users.admin_role` (owner/admin, replaces `platform_admin`) and `users.blocked_at` are account columns.

**Child tables get the column too.** activities, meetings, milestones, project_stages, document_versions, content_stats and the other child tables have no owner column today; they reach it through a parent. They get their own `workspace_id` anyway. That way every query and every RLS policy (P2.6) filters on one column, with no joins. It costs one indexed uuid per row.

**`owner_id` stays, as "who created it".** Access moves to `workspace_id`. `owner_id` is kept for now because P3's assignments and activity feeds need to know who made what. Nothing may use it for access after P2.5. It gets renamed to `created_by` when P3 touches those tables.

**Unique keys move from owner to workspace:**

| Today | After P2.4 |
|---|---|
| checkins (owner_id, date) | (workspace_id, user_id, date) |
| reviews (owner_id, period, period_start) | (workspace_id, user_id, period, period_start) |
| notifications (owner_id, dedupe_key) | (workspace_id, user_id, dedupe_key) |
| settings (primary key owner_id) | workspace_settings (workspace_id) and user_settings (user_id) |

**Backfill (P2.4):** for each existing user, create a personal workspace and an owner membership. Then set each row's `workspace_id` from its `owner_id`, or from its parent's for child tables. Production starts empty (P1.4), so this mainly protects the demo and any copy that already has data.

### Settings split (P2.7)

- **workspace_settings:** business and legal identity (business_name … legal_ids, email, phone, website), bank and payment details, invoice footer, tax mention, brand colour, signature, invoice prefix, base currency and rates, templates_seeded, processes_seeded, last_sweep_at, show_pipeline_data.
- **user_settings:** focus goal, weekdays-only and block length, the Google Calendar connection (google_refresh_token, google_email, google_calendar_id), and the new theme and language.

## How the session carries the workspace

- **Where it lives:** the current workspace is stored on the server-side session row, `auth_sessions.workspace_id`, not in the cookie.
  - The cookie keeps carrying only `sid`.
  - Each device can be in a different workspace.
  - Removing someone from a workspace takes effect on their next request, with no cookie to expire.
- **One helper:** `requireWorkspace()` in `lib/auth.ts` is the only way pages, actions and data functions get a workspace. It returns `{ user, workspace, role }`.
  1. Run `requireAuth()`, then read `session.workspace_id`.
  2. Check that a membership row exists for (workspace, user) in the same query.
  3. If there is no workspace yet, or the membership is gone, fall back to the user's personal workspace and save that on the session row.
- **Switching:** a server action checks membership, updates `auth_sessions.workspace_id`, then redirects to `/`. Nothing else changes.
- **URLs stay as they are** (`/leads/…`, not `/w/<slug>/leads/…`). Opening a record from another workspace shows not-found, like any id you can't see. Workspace slugs in URLs can come later if teams need shareable links; the helper is the only place that would change.

### Side doors (P2.8)

None of these have a browser session, so each carries its own workspace.

| Side door | How it gets its workspace |
|---|---|
| API and MCP tokens, OAuth | `api_tokens` and `oauth_codes` get workspace_id. A token is issued for the workspace you're in, and `McpContext` gains `workspaceId` from the token. |
| Cron | `/api/cron/rules` loops over workspaces instead of users. |
| Files | R2 keys become `w/<workspaceId>/…` (today `newKey(userId, …)`). Confirming an upload checks the key prefix against the current workspace. |
| PDFs, search, export | Go through `requireWorkspace()` like any page. Export covers one workspace. |

### Row-level security (P2.6), the backstop

As built (migration `0005_row_level_security`, `lib/db/index.ts`):

- **Policies:** every workspace, member and settings table has ROW LEVEL SECURITY enabled and FORCED. The policy `workspace_isolation` lets a row through when `workspace_id = app.workspace_id`, or when `app.bypass_rls = 'on'`. With neither set, a query returns no rows, and a write into another workspace fails.
- **Who it binds:** FORCE makes it apply to the tables' owner, which is the role the app connects as. So production needs no second database role (this replaces the draft's "non-owner app role").
- **Setting it:** `db(scope)` runs each query in a short transaction that pipelines `set_config('app.workspace_id', …, true)` before the query. It's transaction-local, so it's safe with Neon's pooler. Drizzle transactions set it once at their start.
- **System mode:** `db("system")` sets the bypass. It's only for code marked `// scoped: <reason>`: clean-up jobs, a token found by its own hash, and helpers that insert children of a row the caller already checked.
- **Plain `db()`:** sets nothing. That's fine for account tables (users, sessions, memberships, passkeys), which have no RLS.
- **Locally:** PGlite runs as a superuser, and superusers always bypass RLS. So every local query first switches to the `alios_app` role (`SET LOCAL ROLE`). The demo and the tests enforce exactly what production does.
- **Cost:** about one extra round trip per query. Measured against Neon from far away: 63 ms plain against 312 ms wrapped, roughly 4 round trips. From Vercel in the same region (about 1 ms per trip) that's about 3–4 ms per query. If it ever matters, the next step is one transaction per request instead of per query.
- **Migrations that update data** after 0005 must `SET LOCAL app.bypass_rls = 'on'` first, or RLS will hide the rows from them.

### Roles and money (P3.3)

- `TenantScope` carries the person's `role` in the workspace, and `db(scope)` sets it as `app.role`. A scope without a role counts as `member`, the least.
- On the money and vault tables (invoices, payments, milestones, expenses, retainers, project_revenue, vault_items, vault_log), migration 0007 extends the policy. Rows show, and can be written, only when the role is `owner` or `admin`.
- So a member's pages, API calls, MCP tools, PDFs and export get no money or vault data, without any per-route check.
- The UI also hides Money and the Vault from members: the nav, More, the project Money tab, and `requireMoneyAccess()` on /money and /vault.
- Tokens act with their owner's current role, read from the membership each time they're used.
- Only an owner changes roles. Transferring ownership makes the old owner an admin.

### Members work, managers configure (PQA, Ali 2026-11-26)

- **Members:** create, edit and delete records: leads, clients, projects, tasks, meetings, documents, content, custom field values.
- **Owners and admins:** change how the workspace works: business profile and bank details, signature, logo, document and invoice templates, processes, rules, work types, pipeline stages, custom field definitions, the pipeline-data toggle, members and invites, billing, and the full export.
- **On the server:** every such action starts with `managerOrError()` or `requireManager()` from `lib/manager.ts`. `lib/manager.test.ts` lists them and fails when one stops checking.
- **Only the owner:** makes admins (by invite, role change or request approval), changes roles, transfers ownership, deletes the workspace.
- **Prices:** members see no prices: a lead's budget, a project's price and spending limit, the team's plan price. These are blanked where they're shown (pages and MCP output, via `withoutPrices()` in `lib/prices.ts`), not in the data layer, because server logic still uses them. A member's save ignores these fields. Tests: `lib/prices.test.ts`, `lib/roles.test.ts`.
- **Removing or leaving:** the person's assigned items in that workspace go back to nobody (`lib/team.ts` dropMember).
- **While a team is locked, it can shrink but not grow** (PQA.F16). Settings → Members stays open. People can leave or be removed, invites can be cancelled, requests declined and admins demoted, so an owner can fit fewer seats before renewing or take off someone who left. Inviting, accepting an invite, approving a request, promoting to admin and transferring ownership are refused (`assertCanGrow()` in `lib/team.ts`, which reads the database's `workspace_locked()`).
- **Menus while locked** (PQA.F17): what stays open is one list, `lib/locked-paths.ts`, read by the proxy check (`lib/lockout.ts`) and by every menu: the sidebar, the phone tabs, More, the settings menu and the Settings index. Pages that won't open stay listed, dimmed with a lock, rather than hidden, so the work is visibly kept, and they are not links that only bounce to Plan. `/settings` and `/more` themselves are open, without what's under them, so a phone can reach Members, Data and Account.

### Request access (PQA.9)

- **No public links.** A record page (lead, project, client, content, lead document) whose record lives in another workspace calls `notFoundOrAccess()` (`lib/access-gate.ts`) instead of `notFound()`.
  - A member of that workspace goes to `/access/<kind>/<id>` and is offered to switch.
  - Someone outside a **team** workspace sees only the workspace's name and can ask to join.
  - Records of personal workspaces, deleted workspaces and unknown ids stay a plain not-found.
- **Requests:** table `access_requests` (workspace level). One open request per person and workspace, throttled, a 7-day wait after a decline. Owners and admins get it in their Inbox and decide on Settings → Members.
- **Approving:** uses the same seat checks as an invite (open invites keep their seats). The requester lands on the record.
- **Tests:** `lib/access-requests.test.ts`.

### The checks that keep it true

- `lib/db/tenancy.test.ts`: every table is classified, and workspace and member tables have `workspace_id` (not null, foreign key, indexed).
- `lib/db/scoping.test.ts` (P2.5): every select, update or delete on workspace data names `workspaceId` in the same statement, or carries a `// scoped:` reason.
- `lib/isolation.test.ts` (P2.9): two workspaces, and reads, writes, RLS, settings, tokens, MCP, files and the rules sweep all try to cross. A deliberate leak (one unscoped `getDeal`) makes it fail.

## Decisions for Ali

1. **Private per member:** check-ins, weekly reviews and focus waits are private to each member, even in a team. Goals are shared. *Recommended as written.*
2. **Google Calendar:** connected per person (user_settings), not per workspace. It's someone's own calendar. The task text lists "integrations" as per workspace; this one is the exception. *Recommended.*
3. **Vault:** vault_items are workspace data. In a team, P3 should limit the vault to owners and admins by default.
4. **`owner_id`:** kept as "created by", and renamed in P3.
