// The nav (P3.9): it follows the kind of workspace (personal for Solo and Pro,
// team for Team), members never see money or the vault, every place that lists
// pages reads lib/nav.ts, and the highlight follows the URL.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ADMIN_NAV, allItems, APP_GROUPS, isActive, navFor, tabsFor, type NavContext } from "./nav";

const hrefs = (ctx: NavContext) => allItems(navFor(ctx)).map((i) => i.href);
const personal: NavContext = { kind: "personal", canSeeMoney: true };
const team: NavContext = { kind: "team", canSeeMoney: true };
const member: NavContext = { kind: "team", canSeeMoney: false };

describe("nav", () => {
  test("a personal workspace has Today, and nothing about other people", () => {
    const h = hrefs(personal);
    assert.ok(h.includes("/today"));
    for (const teamOnly of ["/my-work", "/inbox"]) assert.ok(!h.includes(teamOnly), `${teamOnly} is for teams`);
  });

  test("a team workspace has My work (Today is in it) and the Inbox", () => {
    const h = hrefs(team);
    assert.ok(h.includes("/my-work") && h.includes("/inbox"));
    assert.ok(!h.includes("/today"), "Today is a view of My work in a team");
    assert.ok(isActive("/today", "/my-work"));
  });

  test("Plan and Focus sit right after Today or My work, never folded", () => {
    for (const ctx of [personal, team]) {
      const work = navFor(ctx).find((g) => g.id === "work")!.items.map((i) => i.href);
      const at = work.indexOf("/plan");
      assert.equal(work[at + 1], "/focus");
      assert.ok(["/today", "/inbox"].includes(work[at - 1]), `${ctx.kind}: Plan follows ${work[at - 1]}`);
    }
  });

  test("Documents is sales paperwork: it sits under Sell, not Money", () => {
    const sell = navFor(personal).find((g) => g.id === "sell")!.items.map((i) => i.href);
    assert.deepEqual(sell, ["/pipeline", "/clients", "/documents"]);
  });

  test("members don't get money or the vault, and the empty Business group goes", () => {
    const h = hrefs(member);
    assert.ok(!h.includes("/money") && !h.includes("/vault"));
    assert.ok(!navFor(member).some((g) => g.id === "business"));
    assert.ok(h.includes("/documents"));
  });

  test("each page is listed once, and no item has children", () => {
    for (const ctx of [personal, team, member]) {
      const h = hrefs(ctx);
      assert.equal(new Set(h).size, h.length);
    }
    for (const i of allItems(APP_GROUPS)) assert.ok(!("children" in i), i.href);
  });

  test("the phone's tabs follow the kind, and are all nav pages", () => {
    assert.deepEqual(tabsFor("personal"), ["/", "/today", "/pipeline", "/more"]);
    assert.deepEqual(tabsFor("team"), ["/", "/my-work", "/inbox", "/more"]);
    for (const [kind, ctx] of [["personal", personal], ["team", team]] as const)
      for (const tab of tabsFor(kind)) if (tab !== "/more") assert.ok(hrefs(ctx).includes(tab), `${tab} is a ${kind} page`);
  });

  test("a lead is Pipeline, and Home and the admin overview only on their own URL", () => {
    assert.ok(isActive("/leads/abc", "/pipeline"));
    assert.ok(!isActive("/projects", "/"));
    assert.ok(isActive("/admin", "/admin") && !isActive("/admin/users", "/admin"));
  });

  test("no other file keeps its own list of pages, and the sidebar has no Settings link", () => {
    for (const f of ["components/sidebar.tsx", "app/(app)/more/page.tsx", "components/command-palette.tsx", "lib/crumbs-shared.ts", "components/mobile-tabs.tsx"]) {
      const src = readFileSync(f, "utf8");
      assert.match(src, /@\/lib\/nav|"\.\/nav"/, `${f} reads lib/nav.ts`);
      assert.doesNotMatch(src, /href: "\/pipeline", label:/, `${f} has no nav list of its own`);
    }
    // Settings open from the profile menu and the workspace switcher.
    assert.doesNotMatch(readFileSync("components/sidebar.tsx", "utf8"), /href: "\/settings"/);
    assert.match(readFileSync("components/profile-menu.tsx", "utf8"), /router\.push\("\/settings"\)/);
  });

  test("every nav page has a name and an icon", () => {
    for (const i of [...allItems(APP_GROUPS), ...allItems(ADMIN_NAV)]) assert.ok(i.label && i.icon, i.href);
  });
});
