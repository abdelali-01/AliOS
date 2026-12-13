# AliOS UX rules

One way to do each thing, on every page. If a page needs something these rules don't cover, add the rule here first.

## 0. Navigation
- The nav lives in one place, `lib/nav.ts`, and follows the **kind of workspace**: Solo and Pro are a personal workspace, Team a team one. The sidebar, More, the phone tabs, the command palette and the breadcrumbs all read it. Never list pages anywhere else.
- Flat groups, no nested items: **Work** (Home, Today, Plan, Focus, Projects, Meetings), **Sell** (Pipeline, Clients, Documents), **Business** (Money, Vault; owners and admins), **Studio** (Content). An empty group disappears.
- A personal workspace has nothing about other people: Today (not My work), no Inbox item (the bell holds reminders), no Members, and no assignees (no "Assigned to" picker, no initials chips; `<MembersFeed assigning>` turns them off). It shows only its own data: no Today | Assigned to me tabs, and its items never show in a team's My work, which lists team items only. A team workspace has My work (Today | Assigned to me) and the Inbox in place of Today.
- Documents (proposals, contracts, specs, client files, templates) is sales paperwork: it sits under Sell, never under Money.
- Settings are never in the sidebar. The **profile menu** (bottom) opens Settings, Account, Security, Theme and Sign out. The **workspace switcher** (top) opens this workspace's settings, Plan and billing, and Members (team), then the workspaces.
- Settings have **seven hubs** (`lib/settings-sections.ts`, 2026-12-06): **Workspace** (Profile · Invoicing · Storage), **Team** (Members · Workspaces), **Plan & billing** (Overview · Plans · Billing history), **Customize** (Pipeline · Fields · Processes · Work types), **Connections** (Claude · Calendar), **You** (Account · Security · Appearance · Focus · Data), **Earn** (Invite friends · Commissions). The side menu and `/settings` (cards; the menu on phones) list hubs. Every page opens under its hub's header card (icon, name, one line, live status) and the hub's pages as tabs (`components/settings/hub-tabs.tsx`); a hub with one page shows no tabs. Pages keep their own URLs. Members shows only in a team workspace, Commissions only for earners, and a hub with nothing to show is left out. A new settings page goes into one hub, or `lib/settings-sections.test.ts` fails.
- The admin console uses the same shell with its own nav: docs/admin-console.md.

## 1. Words
- **Lead**: work not won yet. **Project**: work after Won, and your own products. **Client**: the person or company.
- Never "deal", "job", "prospect" or "opportunity" in anything a person reads: UI, errors, toasts, Claude (MCP) tools. Code names (`deals` table, `dealId`) stay.
- "Late" is the one word for past due: "2 days late", "Late tasks", "Nothing late". Never "overdue" in text.
- Never cut off our own words. `truncate` is only for what people typed (names, titles, file names). Fixed labels like choices, tabs and buttons show in full: let a row of choices wrap (`flex flex-wrap`, `whitespace-nowrap` on each) instead of squeezing them into equal columns.

## 2. Page header
- Every page starts with `PageHeader` (`components/ui/section.tsx`).
  - List pages: the default `title` size.
  - A record's own page (lead, project, client, invoice, content piece): `variant="detail"`, with what it is or who it's for in `eyebrow`.
- The page's main actions go in `action`, top-right. View switches, filters and meters go below the header, never in `action`.
- Settings pages use `SettingsHeader`: the page's own heading, one level under its hub's header card (the hub name is the page's h1).

## 3. Switching and filtering
- A record's sections (lead, project): `.tabs`, kept in `?tab=`.
- Switching a page's view (board, table, calendar) or filtering a list: `Segmented` (`components/ui/segmented.tsx`), kept in the URL (`?view=`, `?kind=`, `?status=`…). Counts are optional.
- A filter that narrows a list instantly next to a live search (the vault) may keep its choice on the page instead of the URL, but it looks exactly like `Segmented`.
- **Two switches on one page** (the pipeline's Inbound | Outbound track and its Board | Table view): the one that changes what the page is about comes first, on the left, with counts; the view switch sits at the right of the same row. Each link keeps the other's choice in the URL (`?track=outbound&view=table`). On phones only the first shows, above the list.

## 4. Numbers
- A page's headline numbers: `FigureStrip` (`components/ui/figure.tsx`). Label, value, an optional line under it. Tone (good, due, late) only adds to the words.
- `KpiTile` is only for tiles that open somewhere (Home, project health).
- Dashboards (the admin console): `KpiStrip` (`components/ui/kpi.tsx`), FigureStrip's look plus a trend line and a written definition for each number (docs/admin-console.md).
- A series over time: `BarChart` (`components/ui/bar-chart.tsx`), one colour, the latest and largest values written out, a table for screen readers.

## 5. Lists
- Tabular data: `DataTable` (`components/ui/data-table.tsx`), a `<table>` in `.sheet` that stacks on phones and sorts through the URL. Feeds: `<ul className="sheet divide-y divide-line">` rows.
- A group of rows has a `Section` title, never a hand-made `<h2>`.
- A click anywhere on a row opens it: the title link carries `after:absolute after:inset-0`, and the row is `relative` with a hover tint.
- Folded groups ("Done and archived", "On hold and lost", "Done today", "Show all"): `Collapsible` (`components/ui/collapsible.tsx`).

## 6. Page states
- **Empty:** always `EmptyState`, with the `scene` that fits the content (§19). When the page can add that thing, the empty state has the button to add it. A filtered list that comes up empty says so ("All caught up", "Nothing matches"), not "nothing yet".
- **Loading:** the shape of what's coming, from `components/ui/skeletons.tsx`: `ListSkeleton`, `DetailSkeleton`, `TableSkeleton`, `StatSkeleton`, `FormSkeleton` (settings), or `BlockSkeleton` for one panel. Never a hand-made `animate-pulse` block.
- **Gone:** a record's route has a `not-found.tsx` with `NotFoundState`: what happened and the way back to its list.
- **Failed:** `app/(app)/error.tsx`, with a retry.
- **Information about the whole page** (read-only for your role, a limit reached, the plan ending): `Banner` (`components/ui/banner.tsx`), one per place, never a hand-made tinted box.
- **The plan:** `WorkspaceStatusBanner` shows above every page in a trial's or plan's last 3 days, and once it has ended. It can be hidden for the day, except when the workspace is locked.
- Where adding is the whole point, the empty state *is* the way to add: a lead's template cards, the Files drop zone. A tinted panel with a small scene, a headline that says what to do, one line of why.
- **Fresh vs clear (dashboards):** a tile that has never had anything shows a first-step card (`FirstStep` in `components/home-tiles.tsx`): a small scene, what to do first, one line of why, and the button that makes the first one (the real create flow, often the palette via `PaletteButton`). A tile that has data but is quiet right now stays compact and positive ("You're clear"). A fresh workspace never sees zeros or empty charts: KPIs show "—" with the first step under it.

## 7. Adding
- A **one-field** capture keeps an inline "Add…" bar: task, idea, goal, checklist item, stage, the Pipeline's quick lead.
- Any form with **more fields** opens in a modal from a button: `ModalButton` or `Modal` (`components/ui/modal.tsx`). An `ActionForm` inside a `ModalButton` closes it once saved.
- Whole pages only for the document and template editors and the full New lead form.
- A lead's documents start inline from **template cards** (one per kind; the lead's language is the click, the other language a chip, your own templates in ⋯). One click fills it and opens the editor; no form in between.
- No `<details>` add-forms, and no forms left open on a page.

## 8. Deleting
- **Items** (task, payment, expense, milestone, retainer, note, decision, meeting, time, income, idea, checklist item) delete at once with an Undo toast: `UndoDelete`. Pass server actions with `.bind`, never an inline arrow from a server component.
- **Containers**, things that take others with them (lead, project, document, template, process, credential, invoice draft, stage, rule, store product, creator), ask first: `ConfirmDialog` with a "Delete <thing>" button and a `successText` toast when it stays on the page.
- The trigger always shows the `Trash2` icon: icon only in a page header or a row (with `triggerLabel` / `label`), icon plus "Delete <thing>" in a side panel of text actions.

## 9. Feedback
- Every add, save, delete and status or stage change shows a toast. No silent saves.
- One phrase, no full stop: "Expense added", "Invoice saved", "Task deleted". Two sentences keep their full stops: "Followed up. Next one in 3 days".
- A record's name in a toast goes in curly quotes: “Restaurant website”.
- Status and stage moves offer Undo.

## 10. Buttons
- Opening a form: "New <thing>". Submitting it: "Add <thing>" for a new item, "Save" when editing. Money: "Record payment", "Record income".
- Pending text matches: "Adding…" or "Saving…".
- Create icons match the top bar: `UserPlus` lead, `FolderKanban` project, `ListPlus` task, `Lightbulb` idea, `FilePlus2` invoice; `Plus` for the rest.

## 11. Dates and money
- Use `lib/dates.ts`, never a raw `Intl`/`toLocale*` call in a page:
  - due and follow-up dates: `relativeDay`, or `dueLabel` when it can be late;
  - records and history: `formatDay`, `formatDateTime`, `timeAgo`;
  - counts: `countLabel(n, "day")`, never "1 days".
- Money: always `formatMoney`/`formatBudget`. Recurring: "/ month", "/ year". An empty money cell shows "—".

## 12. Status badges
One badge per kind of status, the same everywhere:
- lead stage: `StageBadge`
- project status: `StatusBadge`
- invoice: `InvoiceBadge`
- document: `DocumentBadge`
- content: `ContentBadge`

"Sent" is neutral on invoices and documents alike: it waits on the client.

## 13. Files
Uploaded files (a client's spec, an old contract, a logo, a screenshot) are not documents: documents are written in AliOS, files arrive from outside.
- Leads, projects and clients each have a **Files** section (`FilesSection`, `components/files/`). On a client it sits after Open leads.
- A lead's or project's Documents tab is two columns (`DocumentsTab`): written documents and their template cards left, files right. It splits by its own width (container query) and stacks when narrow.
- Files show where they belong and, read-only, one level up: a won lead's files on its project ("From the lead · <title>"), every lead's and project's on its client.
- Files has an always-visible **drop zone** (`FilesPanel`): large as the empty state, one line once files exist. Drop, paste or choose, and uploading starts at once: no dialog, no confirm. The queue shows under the zone with a progress bar per file; failures stay with their reason and Retry. The zone is a real file input, so click, keyboard and touch work; dragging is never the only way.
- The zone's title speaks to the record (`copy` on `FilesSection`): "the client's files" on leads, projects and clients, "the cover, B-roll and designs" on a content piece, "the file people get" on a lead magnet. Where a dialog title already names the files, `hideHeader` keeps one heading.
- The label is guessed from the name (a picture is an Asset, "cahier…" a Spec) and changed afterwards from ⋯.
- File icons keep one tone per kind: PDF late, sheets good, slides due, the rest primary. A label filter appears from 5 files.
- Images are tiles that open a preview. Other files are `<ul>` rows that open the file. Row actions live in a "⋯" menu (Download, Rename, Label), next to Undo delete.
- Files are **items**: `UndoDelete`, toast "File deleted". The file leaves the bucket 30 seconds later, once Undo has passed: nothing deleted stays in storage.
- Labels: Spec, Brief, Contract, Design, Asset, Other, shown with `FileBadge` (neutral). It is a label, not a status.
- Toasts: "File added", "3 files added", "File saved", "File deleted".
- Pages only link to `/api/files/<id>`, never to the R2 bucket: files are private and the link is signed when it's opened.

## 14. Phone
The PC layout is the main one; under `md` (768px) the same pages adapt, never a second app.
- Navigation: the bottom tab bar (`components/mobile-tabs.tsx`, from `tabsFor`): Home, Today, Pipeline, More in a personal workspace; Home, My work, Inbox, More in a team; and the round + to create. More lists the rest of the nav, from `lib/nav.ts`, like the sidebar. Nothing else is pinned to the bottom except a record's own contact bar (a lead's Call / WhatsApp / Email). The admin console has no bottom tabs: its top bar opens the drawer. Its hubs show their pages as tabs at the top of the page (`AdminTabs`, `docs/admin-console.md` §2), the same look as a settings hub's tabs.
- Under `sm` a `Modal` is a bottom sheet: full width, from the bottom, its buttons above the keyboard. Desktop keeps the centred card.
- Anything tapped is at least 44px tall on touch. A button that must look small (a row's "⋯", the bell) gets `.hit`, which grows only the tap area.
- `Segmented` and `.tabs` stay on one row and scroll sideways; the current choice scrolls into view. They never wrap into a block.
- Tables (`.sheet table`) stack under `sm`: each row becomes a card. Give every `<td>` after the first a `data-label` with its column name.
- Inputs are 16px on touch. Body text is 15px under `sm`.
- Sticky or fixed bottom bars (save bars, the contact bar, toasts) sit at `bottom-(--tabs-h)`, never `bottom-0`: above the tabs, and on the keyboard while typing.
- Never put information only in `title=`; touch has no hover.
- Every keyboard shortcut has a touch way to do the same, and its hint (`<kbd>`, "Enter to save") hides at phone width or on touch (`max-sm:hidden pointer-coarse:hidden`). Focus mode: tap the ring to pause, the mute button in its header, Sounds and Park as sheets, Android back to minimize.

## 15. Many filters, choices and selections
- **More filter dimensions than `Segmented` holds** (the content studio's pillar, format, platform, CTA, series): one row of a search box and `<select>`s, each kept in the URL (`?q=&pillar=`…). An active filter tints its select and shows as a chip under the row that clears it, with "Clear all". The view switch stays `Segmented`.
- **Picking one type among many** (a call to action's type, a new piece's format): a grid of radio tiles (icon and label, at least 44px), not a `<select>`. The form below shows only the fields that type uses.
- **Ordered items that matter** (a piece's CTAs): cards that drag to reorder, with "Move up" and "Move down" in their ⋯ menu so touch and keyboard can do it too. One can be the main one (a star); the first becomes main when none is.
- **Selecting many** (the content board): a "Select" button turns cards into checkboxes (on desktop, a checkbox also appears on hover). The bulk bar sits at `bottom-(--tabs-h)` and holds the actions; every bulk move offers Undo; bulk delete asks first, as a container would.
- **A long form on its own tab** (Publish): its save button sits in a sticky bar at the bottom, "Save" while there are changes, "Saved" after.
- Copy-ready text (a keyword, a DM reply, a caption) gets a `CopyButton` next to it.

## 16. Plans, limits and upgrades
- **One place to change plan:** Settings → Plan & billing (also in the workspace switcher). Overview shows your plan, its usage and the promo code; Plans shows only the plans this workspace can take (Solo and Pro for a personal workspace, Team for a team), Yearly first with "2 months free", a comparison table, and "Good to know"; Billing history lists what you paid.
- **Every plan change asks first** (`ChangePlanButton`): what changes and when ("Your free trial ends and Pro starts today"). A downgrade that doesn't fit lists what to free first, and can't be confirmed until it fits. Nothing is ever hidden or deleted by a plan change.
- **Every limit ends in the upgrade dialog** (`openUpgrade(reason)`, components/billing): what's full, what the next plan gives, Upgrade, and the free way out in the reason's words. Forms open it on a refusal with `upgrade: true`; toasts don't carry limits any more.
- **Before the limit:** usage sits in the workspace switcher; from 80% the page where it's used shows `UsageNudge` (hidden for the week once dismissed); the trial counts down beside the workspace name.
- **What a bigger plan adds** shows with `PlanTag`, never hidden.
- **Team is bought per seat** (`SeatStepper` on its card): − and + with the total updating as you count, never below the seats in use (members and open invites) or Team's 2, at most 50. It confirms like any plan change, and its toast says "Team now has 4 seats".
- **A plan belongs to a person; workspaces show who covers them.** The Plan page says "Your plan" and lists what it covers (Personal, and your team on Team), or "Ali's plan" in someone else's team, or "Included with <team>" on a personal workspace a seat covers. Only the payer sees the buttons; a Team subscriber changes Team from the team, not from Personal. In the admin console a person's page has one Subscription block, and each of their workspaces says what covers it ("Own plan", "Seat on <team>", "<payer>'s Team"). A personal workspace is labelled "Personal", never "Personal · Personal".
- Members see the plans but not the buttons: only the person the workspace is billed to changes the plan.
- Until online payment, `BILLING_MODE=free` switches plans at once (dev, demo, beta). Without it the buttons say payment opens before launch.
- **Paying (`BILLING_MODE=live`, P5.4) happens in the plan's own confirm dialog** (`CheckoutFlow`), never on a separate checkout page: the steps Plan, Pay, Done; the amount, worked out on the server; then the ways to pay as radio tiles, **Card (CIB or Edahabia)** first and marked Recommended, **BaridiMob or CCP transfer** second.
  - Card asks for nothing: SlickPay gets the account's name and email (its required address is the country). The dialog says the card is typed on SATIM's page and opens it; opening can take up to 30 seconds, and the button says so while it waits. Coming back lands on `/settings/plan/return`, which shows what SlickPay says: paid, still waiting (it checks again by itself), or didn't go through (Try again).
  - BaridiMob shows the account as rows with a Copy button each (numbers `dir="ltr"`), then the payer's details as on mystore's order form (full name, the one on the transfer, and a phone), then the receipt drop zone (picture or PDF, 10 MB) and "Send the receipt". BaridiMob and CCP transfers carry no note, so nobody is asked to write a reference: the order number (AL-…) is ours, shown after sending and on Plan and billing. After it: the received, we check, active timeline.
  - A WhatsApp link ("A question? Message us on WhatsApp") is prefilled with the order number, plan and amount only.
  - **An unfinished payment is never lost:** Plan and billing shows it first (`OpenCheckout`): a card payment to continue or check, a manual one waiting for its receipt (the same panel), a receipt being checked, or a rejected one with the reason and a new upload. Each can be cancelled.

  - Admins check receipts in `/admin/payments` (To check first): Receipt, Approve, or Reject with what the payer reads. Both need a reason for the log.

## 17. Workspaces: start, delete, restore
- **Starting a team workspace is buying Team.** Every entry point (the workspace switcher, the Plan page's Team card, Settings → Workspaces) opens the same dialog (`CreateTeamDialog`): name, colour, seats (2 at least), Monthly/Yearly, the price as you count, "Create · 3 000 DA a month". Buying Team moves your one plan to Team: it covers your personal workspace and this team. A Team plan includes one team workspace; there's no free team workspace.
- **Deleting is for team workspaces, by their owner** (Settings → Workspaces, "Delete this workspace"): what happens, an export link, then the name typed to confirm. It leaves every member's list at once and its plan stops.
- **Restoring:** "Recently deleted" on the same page, with the days left, for 30 days. Then the cron job erases it, files included. The admin log keeps its entries.
- **The personal workspace is never deleted**, except with the account.

## 18. Integrations, connections and storage
AliOS is hosted: whoever runs it sets up the OAuth clients and the storage once, for everyone. The app never shows operator steps (env variables, `.env.local`, redirect URIs, "restart"); those live in `README.md` and `.env.example`. A thing the server can't do yet shows "isn't available right now", nothing more.
- **Per person** (Claude, Google Calendar): each person connects their own account from Settings → Connections. A status card first (icon, name, `Pill`: Connected / Not connected), one line on what it does, and the one button: **Connect** or **Disconnect** (`ConfirmDialog`, saying what stays).
- **Connect where it's needed, too:** where an integration would help (scheduling a meeting), a quiet link connects it and comes back to the same page (`?next=`), never a detour through Settings.
- **Per workspace** (storage): files live in AliOS storage, within the plan, shown as a usage bar. Owners and admins can connect the workspace's own S3-compatible bucket; members see a read-only line.
- **Keys typed in a form** (a bucket's): visible labels with where to find each value, the secret in a password field, shown afterwards only as `••••ABCD`. Connecting needs a recent "confirm it's you".
- **Checking a connection:** the button runs visible steps (Checking keys, Setting up CORS, Checking upload from this browser). Each gets a tick, or the plain reason and what to do next beside the step that failed. Copy-ready config (CORS JSON) gets a `CopyButton` and "Check again".
- **Moving data** (files into or out of a bucket): it runs in the background and resumes by itself. The page shows "Moving files · 42 of 130" while it's open; nothing is unavailable meanwhile.

## 19. The face and illustrations
Everything decorative comes from the logo face (`public/logo/`).
- **Only the logo's parts:** the squircle tile, the pill (an eye), the smile curve and the yellow cursor bar. No stars, blobs, stock icons or other motifs as decoration.
- **Colour:** theme tokens only (`--primary`, `--tint`, `--surface`, `--line-strong`). Yellow `#FFD23F` appears **once per drawing**, always as the cursor. Flat: no outlines, gradients or shadows inside a drawing.
- **Empty states:** `EmptyState scene="…"` with `leads`, `invoices`, `tasks`, `search`, `meetings`, `documents` or `generic` (`components/illustrations/scenes.tsx`). Pick by what the list holds; `compact` stays text-only.
- **The buddy (`components/buddy`)** is the one living face: it lives on its charging dock (sidebar footer: a ring that fills with the friendship, its level, and a status line; a small seat in the header on phones) and travels to where things happen. One living buddy per screen; static faces (`components/face.tsx`) may show status (overdue invoice rows, toasts for wins, empty states, 404, offline, focus mode's own face inside its dialog). **In focus mode** it perches small on the ring's top edge (and on the break ring, and above "Nice work."), never takes its own row, and stays quiet: no thoughts, only reactions (a glance on Distracted, rest while paused, a nod on resume, at halfway and on a parked thought, a cheer when the block ends). Fields there carry `data-buddy-ignore` so it stays on its ring.
- **Where it can go:** a `<BuddySpot id>` or any element marked `data-buddy-card="<id>"` (it perches on the top edge). Send it with `buddyGoTo(id, { stay })`; reactions that should visit pass `faceReact(kind, { spot, amount, isFirstClient })`. Mark list cards you'd like it to roam to with `data-buddy-card`.
- **Typing and secrets:** it sits on the focused field's top-right edge and reads along. Fields that are passwords, carry `data-sensitive`, have sensitive autocomplete or names (password, card, IBAN, token…), or live inside `[data-sensitive-zone]` make it cover its eyes. Mark new secret fields and screens; never show a secret while it looks.
- **It never gets in the way:** quiet while typing, dragging, in a dialog, in a hidden tab, or in calm mode (Settings → Appearance); roaming is a few visits a day; reactions come in varied versions, never the same twice in a row.
- **It writes thoughts, it never speaks:** short typed thoughts in an indigo popup from its head (`components/buddy/buddy-thought.tsx`), one at a time, with at most one action button pair. Copy lives in `buddy.thoughts.*` with several variants; the rules (8 a day, 4 minutes apart, per-kind caps, no line twice a day, tips once ever, calm mode = wins and nudges only) are in `lib/buddy/thoughts.ts`. Nudges only say what's true right now (the "Needs you now" list). While you type or the tab is hidden, a thought waits as a yellow dot on the dock. No sound. Real wins only: `faceReact("happy")` for a task done, `"won"` for a deal won or payment recorded; error toasts make it worried on their own. Never for deletions, rejections or other people's activity.
- **Motion:** short and once (blink 140 ms, reactions up to 900 ms), one moving thing at a time, and none at all under "reduce motion" (expressions still change).
- **Drawings are decoration:** `aria-hidden`, never focusable, fixed size; the meaning is always in the text beside them.

## 20. First run, the tour and each person's sidebar
- **New accounts set up first:** Home sends someone with no `users.onboarded_at` to `/welcome` (only Home redirects, so a link opened mid-setup still works). Everyone who existed before was backfilled. Never gate other pages on it.
- **The wizard asks what shapes the app, one calm question per screen:** a centred column, text first, step dots at the top, "Set up later" in the corner. It moves on at once and saves in the background (a step that didn't save is offered again on the last screen); Enter continues, the browser's Back is the previous step, errors show once, next to the answer. Owners and admins answer how the workspace works (freelancer, agency or other), its fields (up to three, the first is the main one; "Something else" asks for their own words; teams also say how many they are) and its name, currency and logo; everyone picks a look and a focus rhythm. The name is asked only when the account has none. Don't add a step whose answer nothing reads or will read; the sidebar and the plan are not wizard steps.
- **The buddy is met at the end:** the last screen introduces it (rename it there), sums up the answers and starts the tour. It isn't drawn on every step. On the wizard's last screen (outside the app, where the live buddy doesn't run) it appears in person with `<BuddyLive>` and talks in first person through `<BuddySays>` (`components/buddy/buddy-live.tsx`): it drops in and wiggles hello, blinks, follows the pointer, watches the name field, answers a rename and hops when tapped. A static face there reads as decoration.
- **Only one Oli is ever on screen.** Inside the app, a surface that needs Oli (the tour's hello included) reserves a `<BuddySpot>` and calls the live buddy to it with `buddyGoTo`; it never draws a second one. While the tour runs, the daily greeting stays quiet: the tour's hello counts as that day's hello.
- **The setup card never takes over Home.** From 1320px it's a slim card in a right-hand column, sticky; below that, one compact row under the greeting that opens in place. Anatomy: progress ring, one **Next step** with its main button and "Later", then sections that fold with `n/m` counts. Items tick themselves from real data, never by hand; a new item needs a real fact in `lib/data-onboarding.ts`, a section and an icon. It goes when everything is done (the buddy celebrates once) or when hidden from its ⋯ menu.
- **The tour walks the pages, by itself.** It starts the first time someone is in the app (after the wizard or "Set up later") and goes page to page (`lib/tour.ts`), lighting one real element per stop, marked `data-tour="<page>-<thing>"`. When you add a page that matters, give it a stop and mark its element; mark something that renders even when the page is empty. Going elsewhere pauses it (a pill offers Resume), it resumes at the same stop another day, and once finished or ended it never starts by itself again (the card's ⋯ and the profile menu restart it). Arrows move, Esc pauses; under reduced motion nothing slides. **Steps on the same page move directly:** the light and the card glide to the next element with no loading; "Going to…" with a spinner appears only when the tour changes page.
- **Each person's sidebar** (Customize sidebar: the pencil beside the first nav heading, shown on hover or focus and always on touch screens; the profile menu, Settings → Appearance and the tour's last stop): a panel from the right with every page's full name, a switch to hide it and arrows or drag to reorder it within its group; the real sidebar behind is the live preview, and Save / Cancel / Reset stay pinned in view. Never edit inside the sidebar itself. It's per person, account-wide. Prefs only remove or reorder what `navFor()` allows, Home can't be hidden, and the command palette and breadcrumbs ignore them, so a hidden page is always one search away. The phone's tabs and More follow the same prefs.

## 21. Offers someone got

- Every offer a workspace gets (waitlist, campaign link, referral, invite, promo code, founder price, admin gift) is announced **one way**: the buddy's offer card (`components/buddy/offer-celebration.tsx`), with what the offer is and where it came from (`perks.source.*`: "From Sara's page", "Karim invited you").
- Never a toast, a banner or an email for it instead. Record the offer as an `offer_redemptions` row with its `source` and `sourceLabel` and the card picks it up.
- It waits until setup and the tour are done, shows one offer at a time, oldest first, and goes away for the whole workspace on "Got it" or "See my plan".
- The founder price is said as the price on the payer's current plan, never as a number from the offer row.

## 22. Emails
Every email AliOS sends looks the same and is written the same way. Layout: `lib/email/layout.ts`. What each one says: `lib/email/templates.ts`, with its copy in `emails.*`.
- **One look:** a white card on lilac paper. An indigo band holds the buddy's face for this email (`lib/email/faces.ts`), then one heading, short paragraphs, **at most one button** (with the raw link under it), and a footer that says why the email came. Every email has a plain-text part built from the same content, a preheader, and `alt` text on its images. Dark mail apps get the dark palette.
- **The buddy writes the warm ones:** welcome, invites, reminders and payments are in its first person and signed with the name the person gave it (`buddyNameFor`), or Oli for people who haven't met it yet. Security emails (password reset, a newly linked Google account) stay short and factual: the face shows, but there's no sign-off. On a reset it covers its eyes.
- **The waitlist is thanked:** an invite to an email on the waitlist is its own email, with an "Early access pass" (`pass` block) listing only what's true for them: the 30-day trial, the founder price while it's open, the admin's offer, and until when the link works.
- **Faces are PNGs** drawn from the real `BuddyFace` by `npm run email:faces`, never SVG (Gmail and Outlook don't show it). Add an expression to `EMAIL_FACES`, then run it again.
- **Only reminders can be stopped:** trial and founder-price emails carry an unsubscribe link and the one-click `List-Unsubscribe` headers (`lib/email/unsubscribe.ts`). Emails about the account itself (security, payments, a workspace becoming read-only) always go. Opening the link changes nothing; the person presses the button.
- **No new email without a reason that's true right now.** Offers are still never emailed (§21).
- **Check before you ship:** `npm run email:preview` writes every email (light, dark, phone and plain text) to `.data/email-preview/index.html`; `-- --send you@example.com` sends them for real, with the provider key passed in that command's environment only.

## 23. Feedback
- **One card, two ways in:** Oli hands it over as a suggestion scene (`feedback`, last in line: 3 days after sign-up, then 30 days after the person's last feedback, with the usual 3-day gap, calm mode, Not now and Don't suggest this). The profile menu's **Send feedback** opens the same card from the dock at any time, with no Not now or Don't suggest this. Sending from either restarts the 30 days.
- **From Oli it leads with the score:** "How is AliOS working for you?" and five faces (lucide `Angry` to `Laugh`, never emoji) as a radio group: each at least 44px, named ("Very bad" … "Great"), arrows move the choice. Only once a face is picked does the rest unfold. From the menu everything shows at once and the score is optional.
- **Then the kind and the words:** Idea / Problem / Other as radio tiles (`Lightbulb`, `Bug`, `MessageCircle`), and a labelled text box whose label and hint follow the kind. A problem says that the page and browser go with it. Up to 2,000 characters, with a count only near the end.
- **Sending:** "Send" → "Sending…", then a "Feedback sent" toast and a thank-you in the card ("Thank you! It's on its way to Ali"), and the card folds away. A face with no words is still sent, as a score. Errors stay in the card, next to the button.
- **What's sent with it:** the page path (never the query string), browser, screen size and language. No screenshot.
- **Collect-only:** no statuses or replies. Never promise a reply.
