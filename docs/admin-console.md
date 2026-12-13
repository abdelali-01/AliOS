# The admin console

`/admin` is where the founder runs AliOS: every account, workspace, trial,
subscription and payment, and a log of everything an admin did. It is not a
second app. It uses the app's own shell and parts, and follows `docs/ux-rules.md`,
plus the rules below. Add a rule here before you do something new.

## 1. Who can open it
- Only accounts with a `users.admin_role` (P7.7): **owner** or **admin**. Both see and do everything in the console, except that only owners add, change or remove a role (Settings → Admins). Pages use `requirePlatformAdmin()` (returns `adminRole`); owner-only parts use `requirePlatformOwner()`, or hide the control and let `setAdminRole` refuse.
- `npm run admin:grant -- <email> --owner` bootstraps the first owner from the command line. After that, roles are changed in the console, with a reason, and logged (`admin.grant`, `admin.role`, `admin.revoke`). Nobody changes their own role, and the service always keeps at least one owner.
- Every page calls `await requirePlatformAdmin()` inside its own `<Suspense>`, before it reads anything. Anyone else gets the ordinary 404, so the console's existence isn't revealed. `lib/admin-insights.test.ts` fails if a page skips it.
- Nothing outside that Suspense may hold text or numbers: it would be prerendered and sent to anyone. Fallbacks are shapes only (`TableSkeleton`, `StatSkeleton`, `DetailSkeleton`).
- There is no `not-found.tsx` under `/admin`: a page made for admins would tell a stranger the console is there.

## 2. The shell
- `app/(admin)/admin/layout.tsx` renders the app's `Sidebar` with `area="admin"` (its nav is `ADMIN_NAV` in `lib/nav.ts`) and the `TopBar` with `tools={false}` (no search or create; a menu button on phones, where there are no tabs).
- The frame is `--frame-admin`, darker than the app's, with the yellow **Admin** tag next to the brand. You always know which side you're on.
- The footer holds **Back to the app** where the app has Settings. The workspace switcher works as in the app.
- **No Oli.** The console mounts no buddy, tour or scenes, and the sidebar leaves out Oli's dock in admin (2026-12-07).
- **Five hubs, few pages (2026-12-07).** The sidebar lists **Overview**, then four hubs, then **Settings** apart:
  - **Customers**: People (`/admin/users`) · Teams (`/admin/workspaces`) · Subscriptions · Feedback (`/admin/feedback`).
  - **Invites**: Invites sent · Waitlist.
  - **Money**: Payments · Revenue · Partners (commissions).
  - **Growth**: Offers · Promo codes · Campaign links · Referrals · Insights (`/admin/funnel`: usage, the KPIs beyond the overview's four, the funnel).
  - **Settings**: Admins · Admin log.
- A hub's pages are tabs (`AdminTabs`, drawn by `AdminPage` above the header). Each tab keeps its own URL, and the hub's sidebar item stays highlighted on its tabs and the records under them (`also`). The hubs and their tabs live in `ADMIN_HUBS` in `lib/nav.ts`; breadcrumbs read them too. A new admin page goes in a hub as a tab. A new hub needs a reason: the founder's day is managing customers and sending invites.
- **The overview is a to-do list**, not a dashboard: find a customer, **Send invites**, four numbers (monthly revenue, trials, at risk, sign-ups), then **To do** with the action on each row (Approve or Reject a payment, Extend a trial, Open a person, Invite the waitlist, Check flagged referrals, Read this week's feedback). Each part loads and fails on its own, so one broken query can't blank the page.

## 3. Page anatomy
Every admin page is built from `app/(admin)/admin/parts.tsx`, top to bottom:
1. **`AdminPage`**: the tab title, then the one `PageHeader`. A list page has a title and one line saying what it lists. A record's page (a user, a workspace) uses `eyebrow` for what it is ("Account", "Team · created 3 Nov 2026").
2. **Numbers**, if the page has headline numbers: `KpiStrip` on dashboards (Overview, Revenue), `FigureStrip` for a record's facts.
3. **Filters**: `Segmented` for one dimension with counts (standing, signed up or not), then `FilterBar` (search plus any `<select>`). Everything stays in the URL.
4. **The list**: `DataTable`. Rows open the record. Sortable columns sort through `?sort=&dir=`. Long lists page with `Pager` (`?page=`, or `?before=` for the log).
5. **Sections** below, each a `Section` with a title.

Dates use `day()` (from `parts.tsx`), `formatDateTime` and `timeAgo`. Money uses `formatMoney(n, "DZD")`. Where a subscription stands is always `StandingPill`.

## 4. Numbers (KPIs)
- Every KPI has a written **definition**, passed to `KpiStrip`. Definitions are listed in the "How these are counted" fold under the strip, never only on hover.
- A KPI that's a count of rows links to those rows (`href`).
- Tone is for meaning only: `due` when something will need action soon, `late` when it already does. A number that's simply small isn't late.
- Estimates say so in their name: "Monthly revenue (est.)" is list price, and real money received is under Revenue.
- The numbers come from `lib/admin-insights.ts`, and each one has a hand-count test in `lib/admin-insights.test.ts`. Add the test with the KPI.

Today's KPIs:

| KPI | Definition |
|---|---|
| Monthly revenue (est.) | List price of every paying or grace subscription, monthly (yearly ÷ 12). Subscriptions are per person (one Team plan counts once, not per workspace) |
| Active trials | People on a trial not yet ended; the line under it counts those ending within 7 days. Members a paid Team seat covers aren't counted |
| Trial to paid | People who ever paid ÷ people whose trial is over (paid, or ended without paying). Members a paid Team seat covers aren't counted |
| At risk | Paid plans in grace or past their end, not renewed. Locked is counted apart |
| Signups this week | New accounts since Monday 00:00 UTC, with a 12-week trend |
| Active people | Distinct people with a session active in the last 7 days (24 hours and 30 days beside it) |
| Waitlist to signup | Waitlist emails that have an account ÷ all waitlist emails |
| Files stored | Bytes of every file not deleted |
| Sign-ups, 7 days | New accounts in the last 7 days; the line under it names the biggest sources (`users.signup_source`) |
| Activation | Of people who signed up in the last 30 days and at least 3 days ago: those with a client and a first quote or invoice within 3 days ÷ all of them |

Growth (launch, `lib/admin-growth.ts`, tested in `lib/admin-growth.test.ts`):

| KPI | Definition |
|---|---|
| Funnel stages | Signed up, confirmed email, finished setup, first client, first quote or invoice (invoice or any document), activated in 3 days, paid. Each stage counted on its own, in any workspace the person pays for, by source and by signup week |
| Hit 3 projects on Solo | People who signed up in the last 90 days and were stopped at least once by Solo's open-project limit (`limit_hits`) ÷ everyone who signed up then; then where each stands now: Pro, Solo, still trialing, gone |
| Campaign link | Sign-ups whose source is `campaign:<slug>`, activated, paid, their total payments, and commission not yet paid out |
| Founders | People with `founder_at`; founder revenue a month is those paying now at their founder price (yearly: 10 months ÷ 12); days left until 23:59 Algiers on the last day |

Needs attention starts with what waits on an admin: receipts to approve (Payments) and referral credits flagged (Referrals).

Usage (P7.8), from `lib/activity-time.ts`, tested in `lib/activity-time.test.ts`. A **counted minute** is a heartbeat ping (`components/heartbeat.tsx`, every 60 s while a tab is visible and was used in that minute) at least 50 s after the last counted one, per person, workspace and UTC day: several tabs count once. **Focus minutes** are finished `time_entries` with mode `focus`, their length less their pauses.

| KPI | Definition |
|---|---|
| Online now | Distinct people with a ping in the last 5 minutes |
| Active time | Counted minutes in the last 7 days ÷ people with at least one then |
| Focus time | Focus minutes of blocks started in the last 7 days, everyone, in hours |
| Stickiness | People active today (UTC) ÷ people active in the last 30 days |

The same numbers appear per person (Users list, a user's page) and per workspace (its members and its use per day). "Last seen" (sessions, every 5 minutes) stays on a user's Sessions table; everywhere else the console shows **Last online**, from the heartbeat.

Cohort conversion and churn need the subscription history (P7.6). Until then they aren't shown, rather than guessed.

## 5. Reading a workspace
- Its name, kind, plan and standing are the service's own facts: they show at once.
- Its **counts** (open projects, leads, clients, invoices, tasks, documents, file storage), its **members** with their usage, and its **usage** (active and focus minutes per day) show at once (P7.8). The **records themselves** (names, notes, amounts, files) never appear anywhere in the console, so there is nothing to unlock and no reason gate. Old `workspace.open` entries in the log date from the gate that P7.8 removed.
- No workspace content (names of leads, invoice amounts, file names) appears anywhere else in the console: counts only.

## 6. Changing anything
- The console is **read-only by default**. A change is a server action in `app/actions/admin.ts` that runs through `adminAction()` (`lib/admin-audit.ts`): it writes the log entry and the change in one transaction, so neither happens without the other.
- Every change asks for a reason (`requireReason()`, 10 to 500 characters, stored in the log entry). It opens in `<AdminActionButton>` (`app/(admin)/admin/action-button.tsx`): a dialog whose title names the target ("Extend the trial of Studio Nour"), the action's own fields, the reason, then a toast, like everywhere else. A destructive change (block, lock, remove) uses the danger button.
- The log can't be changed or deleted, by anyone (a database trigger).

### The manual actions (P7.3)
| Where | Action | Log | What it does |
|---|---|---|---|
| A user's page | Block / Unblock | `user.block`, `user.unblock` | Ends every session at once; sign-in (every method, through `startSession`), the cookie gates and API/MCP tokens refuse them until unblocked. Not yourself; another admin only by an owner. |
| A user's page, or a workspace's page (acts on the person it's billed to) | Record a payment | `payment.record` | A `billing_payments` row (with `user_id`, the payer) (provider `manual`, method and reference in `provider_ref`), then paid on that plan for one more period from the later of today and its current end. Runs `onPaymentRecorded` (commissions, referral rewards). |
| A user's or workspace's page | Extend trial | `trial.extend` | Adds days from the later of today and the trial's end. Trials only. |
| A user's or workspace's page | Apply an offer | `offer.apply` | See §9. |
| A user's or workspace's page | Lock / Unlock | `workspace.lock`, `workspace.unlock` | Locks the person's subscription: every workspace billed to them goes read-only for its members, like an unpaid one. Unlock goes back to paying if it has a paid period, else to its trial; its dates still apply. |
| Admins | Add, change, remove | `admin.grant`, `admin.role`, `admin.revoke` | Owners only (§1). |

## 7. States
- **Loading:** each page's Suspense fallback is the shape of what's coming.
- **Empty:** every list has an `EmptyState`. It says why it's empty: nothing yet ("No accounts yet"), or nothing matches the filter ("Nothing matches").
- **Errors:** `app/(admin)/admin/error.tsx` is the app's error page, inside the admin shell.

## 8. Privacy
- No personal data in URLs beyond a record's id. Searches by email use the query string of a GET form, which stays in the admin's own history.
- Never show a password hash, a token, a TOTP secret or a session id. Sessions show the browser, when they started and when they were last seen.

## 9. Offers, promo codes and commissions (P7.9)
- An **offer** is what the service gives a workspace (`lib/offers.ts`): a longer trial (`trial_days`: a trial of N days from when it's applied, never shortening one; trialing workspaces only), a free period (`free_period`: N months of a plan, the workspace becomes paying, stacking on a running period), a discount (`percent_off`: N % for M months, or for good) or a locked price (`fixed_price`: N DZD a month, for good). It changes `subscriptions` (discount_pct, discount_until, custom_price), which only the service writes.
- It reaches a workspace through a **promo code**, an **invite**, a **referral** or an **admin** ("Apply an offer" on the workspace page, with a reason). Each time is a row in `offer_redemptions`, shown on the workspace page.
- A **promo code** (`lib/promo.ts`) carries one offer, can be limited in uses and time, and is typed at sign-up (`?promo=CODE` fills the field) or in Settings → Plan. A workspace uses **one promo code, ever** (unique index).
- A code can belong to **any account** (the affiliate: a creator, a partner, later an active user), given by email, with a commission %. Blocked accounts can't own one. A code counts on **one payment**: the one it's used on, which earns the affiliate their share once (`onPaymentRecorded` in `lib/payments.ts`). The % on an admin's code or a campaign link can be changed later ("Change %", logged `promo.commission` / `campaign.commission`); commissions already earned stay. Commissions are paid out by hand, then marked on Money → Commissions, which lists the earner (linked to their user page) and where it came from (the code or `/r/<slug>`).
- **Commission access** (2026-12-06, `lib/creator-codes.ts`): on Money → Commissions an admin gives a chosen person a total % (logged `commission.grant`). They make up to 5 codes of their own and split that total per code between the customer's discount and their share; the split locks at first use. Changing the total (`commission.total`) keeps each discount and shrinks their share first; removing access (`commission.revoke`) pauses their codes. An admin can't change the split of someone's own code.
- Earners see their own codes, links and commissions (no payer named) in **Settings → Commissions** (`lib/earnings.ts`). The page is listed only for someone who owns a code or a link, or has earned before.
- The revenue estimate counts each subscription at its offer price (`monthlyValue`): the locked price if any, less a running discount.
- Creating or archiving offers and codes, and marking a commission paid, are catalogue changes: logged, without a reason. Anything that changes one workspace or account needs a reason.

## 10. Waitlist and invites (P7.10)
- **Import CSV** on the Waitlist page takes any cell that looks like an email (`lib/emails-in.ts`, the same rule in the browser's count and on the server), adds each once with a source, and logs `waitlist.import` with how many were found and added. `npm run waitlist:import` still works for the command line.
- An **invite** (`lib/platform-invites.ts`) emails a link to `/join/<token>`, good for 14 days, with an offer or none. People who already have an account are skipped. A new invite or a resend replaces the earlier link; Revoke kills it. Each is logged (`invite.send`, `invite.resend`, `invite.revoke`). States: sent, opened (the link was followed), joined, expired, revoked.
- `/join/<token>` marks it opened, keeps the token in an http-only cookie for 14 days and opens sign-up with the email filled in. Signing up **with the invited email**, by password or Google, applies its offer (`source: invite`) and marks it joined (`lib/signup-perks.ts`). Another email gets nothing from it.
- From the Waitlist: tick emails and **Invite selected**, or **Invite those not joined yet** (waitlist emails with no account and no live invite, 200 at a time).

## 11. Referrals (P7.11, redesigned for launch B4)
- Everyone has a referral link, `/r/<code>` (Settings → Invite friends, `lib/referrals.ts`). Signing up through it, by password or Google, records the referral (never your own, once per person) and adds **referredBonusDays** (default 7) to the new person's trial, announced by the buddy with the referrer's first name.
- The referred person's **first payment** earns the referrer a **credit** (`referral_credits`): rewardPct (default 50) of what they paid for their first month (a year counts as 10 months). It's **pending** for holdDays (default 14); the cron job then makes it **available** if the person still pays, else **void**. Available credits last 12 months and come off **one checkout each**, oldest first, never more than rewardPct of a month of what's bought; the credit is **used** once that checkout is paid.
- A credit whose new person shares the referrer's inbox (Gmail dots and +tags ignored), sign-up device (hash of IP and browser) or payer name is **flagged** instead. Release or void it on Growth → Referrals, with a reason (`referral.flag`).
- The rules are set on Growth → Referrals (`platform_settings` key `referral`, logged as `referral.settings`). Each credit is logged as `referral.credit` by `service`.
- Code inside a transaction reads settings through that transaction (`referralSettings(tx)`): the embedded database has one connection, and a second one waits forever.

## 12. Campaign links and the founder price (launch)
- A **campaign link** (`lib/campaigns.ts`, Growth → Campaign links) is `/r/<slug>` with a label ("Instagram DM"), an offer, an optional creator (any account) with a commission %, a most-uses and a last day. `/r/<slug>` tries a campaign first, then a personal referral code. Signing up through it applies the offer (`source: campaign`, label shown by the buddy), counts the use and sets `signup_source = campaign:<slug>`. Its creator earns the commission on that person's payments (`onPaymentRecorded`; a promo code's affiliate comes first; never on their own payments). Creating and turning off are catalogue changes: logged (`campaign.create`, `campaign.disable`), no reason. A link's offer and commission don't change: make a new link.
- The **founder price** (`lib/founder.ts`, the card on Growth → Offers): anyone whose checkout starts before the last day (23:59 Algiers) gets Solo and Pro at the founder price, kept for life unless they stop for more than 30 days. Changing the day or prices is logged as `founder.settings`, no reason; founders already locked keep their price.
- Every offer a workspace gets is announced by the buddy (docs/ux-rules.md §21).

## 13. Feedback (2026-12-07)
- **Customers → Feedback** (`/admin/feedback`) lists what people sent from Oli's card or the profile menu (docs/ux-rules.md §23), newest first: the kind, the face they picked, their words, who and from which workspace, the page path, browser and screen, and whether it came from Oli or the menu.
- Four numbers for the last 30 days: how much feedback came in, the average score (faces only, 1 to 5), ideas, and problems. Filters: the kind, and "With words".
- **Read-only.** Feedback is collected, not answered: no status, reply or email. People were told only "Ali reads every one".
- It's sent to the service, not a workspace's data, so there's **no reason gate**, and reading it isn't logged.
