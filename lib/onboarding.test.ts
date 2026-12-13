// First-run setup, the tour and the checklist (P8.1), and each person's own
// sidebar. Pure rules, plus the checklist's facts read from a real database.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { allItems, applySidebarPrefs, cleanSidebarPrefs, navFor, type NavContext } from "./nav";
import { MAX_FIELDS, WORK_FIELDS, WORK_KINDS, activated, checklist, currentStep, groupsOf, needsWelcome, nextItem, teamSizeFor, toggleField, wizardSteps, type ChecklistFacts } from "./onboarding";
import { resumeIndex, tourFor } from "./tour";

const owner: NavContext = { kind: "personal", canSeeMoney: true };
const member: NavContext = { kind: "team", canSeeMoney: false };
const hrefs = (ctx: NavContext, prefs: Parameters<typeof applySidebarPrefs>[1]) => allItems(applySidebarPrefs(navFor(ctx), prefs)).map((i) => i.href);

describe("onboarding: who sees what", () => {
  test("a new account goes to /welcome until it finishes or chooses later", () => {
    assert.equal(needsWelcome(null, {}), true);
    assert.equal(needsWelcome(null, { skippedAt: "2026-12-04T10:00:00Z" }), false);
    assert.equal(needsWelcome(new Date(), {}), false, "onboarded (or backfilled before this existed)");
  });

  test("owners and admins say how the workspace works and what it does; members set up only their own things", () => {
    assert.deepEqual(wizardSteps({ role: "member", hasName: true }), ["look", "focus"]);
    assert.deepEqual(wizardSteps({ role: "admin", hasName: true }), ["work", "field", "workspace", "look", "focus"]);
    assert.deepEqual(wizardSteps({ role: "owner", hasName: true }), ["work", "field", "workspace", "look", "focus"]);
  });

  test("the name is asked only when the account has none", () => {
    assert.equal(wizardSteps({ role: "owner", hasName: false })[0], "name");
    assert.equal(wizardSteps({ role: "member", hasName: false })[0], "name");
    assert.ok(!wizardSteps({ role: "owner", hasName: true }).includes("name"));
  });

  test("resumes where they left off, never on a step that isn't theirs", () => {
    const steps = wizardSteps({ role: "member", hasName: true });
    assert.equal(currentStep(steps, undefined, "focus"), "focus");
    assert.equal(currentStep(steps, "look", "focus"), "look", "the URL wins");
    assert.equal(currentStep(steps, "workspace", "rhythm"), "look", "not a member's step, nor one that's gone");
  });

  test("fields: up to three, the first picked is the main one, unpicking frees a place", () => {
    let f = toggleField([], "video");
    f = toggleField(f, "film");
    f = toggleField(f, "photo");
    assert.deepEqual(f, ["video", "film", "photo"]);
    assert.deepEqual(toggleField(f, "developer"), f, "a fourth is refused");
    assert.deepEqual(toggleField(f, "video"), ["film", "photo"], "film becomes the main one");
    assert.equal(WORK_FIELDS.length, new Set(WORK_FIELDS).size);
    assert.equal(MAX_FIELDS, 3);
  });

  test("a freelancer is a team of one; others say how many they are", () => {
    assert.equal(teamSizeFor("freelancer", "6-15"), "solo");
    assert.equal(teamSizeFor("agency", "6-15"), "6-15");
    assert.equal(teamSizeFor("other", null), null);
    assert.ok(!(WORK_KINDS as readonly string[]).includes("creator"), "brand deals aren't part of AliOS");
  });
});

describe("onboarding: the setup card", () => {
  const base: ChecklistFacts = { onboarded: true, canManage: true, team: false, businessName: false, logo: false, leads: 0, clients: 0, documents: 0, focusBlocks: 0, calendar: false, claude: false, others: 0, tourDone: false };

  test("items tick from real data only", () => {
    const items = checklist({ ...base, leads: 2, focusBlocks: 1, logo: true });
    const done = Object.fromEntries(items.map((i) => [i.id, i.done]));
    assert.equal(done.setup, true);
    assert.equal(done.lead, true);
    assert.equal(done.focus, true);
    assert.equal(done.logo, true);
    assert.equal(done.client, false);
    assert.equal(done.profile, false);
  });

  test("a first quote or invoice is an item; activated is a client plus one (launch B7)", () => {
    const doc = checklist({ ...base, documents: 1 }).find((i) => i.id === "document")!;
    assert.equal(doc.done, true);
    assert.equal(doc.group, "work");
    assert.equal(checklist(base).find((i) => i.id === "document")!.done, false);
    assert.equal(activated({ clients: 1, documents: 0 }), false);
    assert.equal(activated({ clients: 0, documents: 2 }), false);
    assert.equal(activated({ clients: 1, documents: 1 }), true);
  });

  test("members don't get the business, Claude or invites; only teams get invites", () => {
    const m = checklist({ ...base, canManage: false, team: true }).map((i) => i.id);
    for (const id of ["profile", "logo", "document", "claude", "invite"]) assert.ok(!m.includes(id as never), `${id} isn't a member's`);
    assert.ok(!checklist(base).some((i) => i.id === "invite"), "a personal workspace has nobody to invite");
    assert.ok(checklist({ ...base, team: true }).some((i) => i.id === "invite"));
  });

  test("setting up later leaves 'Finish setting up' as the next step", () => {
    const items = checklist({ ...base, onboarded: false });
    assert.equal(nextItem(items, [])?.id, "setup");
    assert.equal(items.find((i) => i.id === "setup")!.href, "/welcome");
  });

  test("the next step skips what's done and what was put off, then comes back to it", () => {
    const items = checklist({ ...base, tourDone: true });
    assert.equal(nextItem(items, [])?.id, "profile");
    assert.equal(nextItem(items, ["profile"])?.id, "logo");
    const onlyLater = checklist({ ...base, tourDone: true, businessName: true, logo: true, leads: 1, clients: 1, documents: 1, focusBlocks: 1, calendar: true, claude: true });
    assert.equal(nextItem(onlyLater, []), null, "all done");
    const left = checklist({ ...base, tourDone: true, businessName: true, logo: true, leads: 1, clients: 1, documents: 1, focusBlocks: 1, claude: true });
    assert.equal(nextItem(left, ["calendar"])?.id, "calendar", "only put-off ones left: offer them again");
  });

  test("sections in order with counts; a member has no business or team section", () => {
    const g = groupsOf(checklist({ ...base, team: true, leads: 1 }));
    assert.deepEqual(g.map((x) => x.id), ["start", "business", "work", "connect", "team"]);
    assert.deepEqual(g.find((x) => x.id === "work")!.done, 1);
    assert.deepEqual(g.find((x) => x.id === "work")!.items.length, 4);
    const member = groupsOf(checklist({ ...base, canManage: false, team: true }));
    assert.deepEqual(member.map((x) => x.id), ["start", "work", "connect"]);
  });
});

describe("sidebar: each person's own", () => {
  test("hides and reorders, and drops a group left empty", () => {
    const h = hrefs(owner, { hidden: ["/content", "/meetings"], order: { sell: ["/documents", "/pipeline"] } });
    assert.ok(!h.includes("/content") && !h.includes("/meetings"));
    const sell = applySidebarPrefs(navFor(owner), { order: { sell: ["/documents", "/pipeline"] } }).find((g) => g.id === "sell")!;
    assert.deepEqual(
      sell.items.map((i) => i.href),
      ["/documents", "/pipeline", "/clients"],
      "pages they never placed keep their place, after the placed ones",
    );
    assert.ok(!applySidebarPrefs(navFor(owner), { hidden: ["/content"] }).some((g) => g.id === "studio"), "Studio is gone with Content");
  });

  test("Home can't be hidden", () => {
    assert.ok(hrefs(owner, { hidden: ["/"] }).includes("/"));
    assert.deepEqual(cleanSidebarPrefs({ hidden: ["/", "/content"] }), { hidden: ["/content"] });
  });

  test("prefs never reveal a page: no Money for members, whatever they store", () => {
    const h = hrefs(member, { order: { business: ["/money", "/vault"] } });
    assert.ok(!h.includes("/money") && !h.includes("/vault"));
  });

  test("a forged save keeps only known pages and groups", () => {
    const clean = cleanSidebarPrefs({ hidden: ["/content", "/content", "https://evil.example", 42], order: { sell: ["/pipeline", "/money"], nope: ["/"] }, extra: true });
    assert.deepEqual(clean, { hidden: ["/content"], order: { sell: ["/pipeline"] } });
    assert.deepEqual(cleanSidebarPrefs(null), {});
    assert.deepEqual(cleanSidebarPrefs("x"), {});
  });

  test("the command palette still lists hidden pages (it reads navFor, not the prefs)", () => {
    const palette = allItems(navFor(owner)).map((i) => i.href);
    assert.ok(palette.includes("/content"));
  });
});

describe("the tour", () => {
  const every = allItems(navFor(owner)).map((i) => i.href);

  test("walks the pages: hello first, 'make it yours' last, every id unique", () => {
    const stops = tourFor({ shownHrefs: every, canManage: true });
    assert.equal(stops[0].id, "welcome");
    assert.equal(stops[0].spot, null);
    assert.equal(stops.at(-1)!.id, "customize");
    assert.equal(new Set(stops.map((s) => s.id)).size, stops.length);
    for (const href of ["/today", "/plan", "/focus", "/projects", "/pipeline", "/clients", "/documents", "/money", "/vault", "/content"]) {
      assert.ok(stops.some((s) => s.href === href), `visits ${href}`);
    }
  });

  test("pages they hid are skipped", () => {
    const stops = tourFor({ shownHrefs: every.filter((h) => h !== "/content" && h !== "/meetings"), canManage: true });
    assert.ok(!stops.some((s) => s.href === "/content" || s.href === "/meetings"));
  });

  test("members don't visit Money or the Vault", () => {
    const stops = tourFor({ shownHrefs: [...every, "/money", "/vault"], canManage: false });
    assert.ok(!stops.some((s) => s.id === "money" || s.id === "vault"));
  });

  test("resumes at the stop they reached, or from the start", () => {
    const stops = tourFor({ shownHrefs: every, canManage: true });
    assert.equal(stops[resumeIndex(stops, "focus")].id, "focus");
    assert.equal(resumeIndex(stops, "money-gone"), 0);
    assert.equal(resumeIndex(stops, undefined), 0);
  });
});
