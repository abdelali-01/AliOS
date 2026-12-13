// Custom stages (P4.3): each workspace adds, renames, reorders and removes its
// lead stages, and edits its project processes, while its leads and projects
// keep working and other workspaces see none of it.
import { before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { TenantScope } from "./scope";

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
process.env.APP_ENCRYPTION_KEY ??= randomBytes(32).toString("base64");

let A: TenantScope;
let B: TenantScope;

before(async () => {
  const { db, schema } = await import("./db");
  const { createTeamWorkspace } = await import("./team");
  const sys = await db("system");
  const [u] = await sys.insert(schema.users).values({ email: "stages@pipeline.test", name: "Stages", passwordHash: "x" }).returning();
  A = { workspaceId: await createTeamWorkspace(u.id, "Atlas"), userId: u.id, role: "owner" };
  B = { workspaceId: await createTeamWorkspace(u.id, "Baraka"), userId: u.id, role: "owner" };
});

const keys = (p: { key: string }[]) => p.map((s) => s.key);

describe("lead stages", () => {
  test("a workspace that never edited its stages uses the defaults", async () => {
    const { getPipeline } = await import("./pipeline");
    const { DEFAULT_PIPELINE } = await import("./stages");
    assert.deepEqual(await getPipeline(A), DEFAULT_PIPELINE);
  });

  test("keys are made from the name, unique, and never a closed stage's", async () => {
    const { stageKey } = await import("./pipeline");
    assert.equal(stageKey("Contrat envoyé", []), "contrat_envoye");
    assert.equal(stageKey("New", ["new"]), "new_2");
    assert.equal(stageKey("Won", []), "won_2");
    assert.equal(stageKey("عرض", []), "stage");
  });

  test("add, rename, reweight and reorder: leads stay where they are and still count as open", async () => {
    const p = await import("./pipeline");
    const { createLead, moveStage } = await import("./ops/deals");
    const { listDeals } = await import("./data");
    const { stageLabel, stageWeight, firstStage, nextStage } = await import("./stages");

    const lead = await createLead(A, { title: "Riad website", stage: "proposal" });
    const key = await p.addStage(A, "Contract sent", 90);
    assert.equal(key, "contract_sent");
    await p.updateStage(A, "proposal", { label: "Devis envoyé" });
    await p.updateStage(A, "qualified", { chance: 30 });
    await p.shiftStage(A, "qualified", -1); // Qualified before New

    const stages = await p.getPipeline(A);
    assert.deepEqual(keys(stages), [
      "qualified", "new", "discovery", "proposal", "negotiation", "contract_sent",
      "outbound_researched", "outbound_contacted", "outbound_followed_up", "outbound_replied",
      "won", "on_hold", "lost",
    ]);
    assert.equal(stageLabel(stages, "proposal"), "Devis envoyé");
    assert.equal(stageWeight(stages, "qualified"), 0.3);
    assert.equal(firstStage(stages), "qualified");
    assert.equal(nextStage(stages, "negotiation"), "contract_sent");
    assert.equal(nextStage(stages, "contract_sent"), "won");

    // The lead kept its stage through the rename, under its new name.
    const open = await listDeals(A, "open");
    assert.equal(open.find((d) => d.id === lead.id)?.stage, "proposal");

    // A lead moves into the new stage, is still open there, and its activity uses the names.
    await moveStage(A, lead.id, "contract_sent");
    assert.ok((await listDeals(A, "open")).some((d) => d.id === lead.id && d.stage === "contract_sent"));
    // A new lead starts in the first stage, whatever it is now.
    assert.equal((await createLead(A, { title: "Cold lead" })).stage, "qualified");
    // An unknown stage is refused, listing the real ones.
    await assert.rejects(() => moveStage(A, lead.id, "negotiating"), /Unknown stage "negotiating"\. The stages are: qualified \(Qualified\)/);
  });

  test("winning a lead from a custom stage still makes its project", async () => {
    const { createLead, moveStage } = await import("./ops/deals");
    const { getDeal } = await import("./data");
    const lead = await createLead(A, { title: "Hotel booking app", stage: "contract_sent" });
    const { hint } = await moveStage(A, lead.id, "won");
    assert.equal(hint?.project?.created, true);
    assert.equal((await getDeal(A, lead.id))?.projectId, hint?.project?.id);
  });

  test("removing a stage moves its leads first; closed stages and the last open one stay", async () => {
    const p = await import("./pipeline");
    const { createLead } = await import("./ops/deals");
    const { getDeal } = await import("./data");
    const lead = await createLead(A, { title: "Pharmacy shop", stage: "discovery" });

    await assert.rejects(() => p.removeStage(A, "won", "new"), /can be renamed but not removed/);
    await assert.rejects(() => p.removeStage(A, "discovery", "lost"), /another open stage/);
    await assert.rejects(() => p.removeStage(A, "discovery", "discovery"), /another open stage/);

    assert.equal(await p.removeStage(A, "discovery", "negotiation"), 1);
    assert.equal((await getDeal(A, lead.id))?.stage, "negotiation");
    assert.ok(!keys(await p.getPipeline(A)).includes("discovery"));

    // Down to one open stage, which can't go.
    for (const k of ["new", "proposal", "negotiation", "contract_sent"]) await p.removeStage(A, k, "qualified");
    await assert.rejects(() => p.removeStage(A, "qualified", "qualified"), /at least one open stage/);
    // Renaming Won is allowed; it stays Won to everything else.
    await p.updateStage(A, "won", { label: "Signé" });
    await assert.rejects(() => p.updateStage(A, "won", { chance: 50 }), /Only open stages/);
    const { stageLabel } = await import("./stages");
    assert.equal(stageLabel(await p.getPipeline(A), "won"), "Signé");
  });

  test("names stay unique and sane", async () => {
    const p = await import("./pipeline");
    await assert.rejects(() => p.addStage(A, "  "), /Name the stage/);
    await assert.rejects(() => p.addStage(A, "Qualified"), /already a stage/);
    await assert.rejects(() => p.updateStage(A, "qualified", { label: "signé" }), /already a stage/);
    await assert.rejects(() => p.updateStage(A, "qualified", { chance: 120 }), /0 to 100/);
  });

  test("another workspace's stages and leads are untouched", async () => {
    const { getPipeline, updateStage } = await import("./pipeline");
    const { createLead } = await import("./ops/deals");
    const { DEFAULT_PIPELINE } = await import("./stages");
    assert.deepEqual(await getPipeline(B), DEFAULT_PIPELINE);
    const lead = await createLead(B, { title: "Baraka lead" });
    assert.equal(lead.stage, "new", "B's first stage is still New");
    // A stage key that only exists in A is unknown to B.
    await assert.rejects(() => updateStage(B, "contract_sent", { label: "x" }), /no longer exists/);
    // RLS: B's scope can't see A's stage rows at all.
    const { db, schema } = await import("./db");
    const seen = await (await db(B)).select().from(schema.pipelineStages).where(eq(schema.pipelineStages.workspaceId, A.workspaceId));
    assert.equal(seen.length, 0);
  });
});

describe("outbound track (P4.5)", () => {
  let O: TenantScope;
  before(async () => {
    const { db, schema } = await import("./db");
    const { createTeamWorkspace } = await import("./team");
    const sys = await db("system");
    const [u] = await sys.insert(schema.users).values({ email: "outbound@pipeline.test", name: "Out", passwordHash: "x" }).returning();
    O = { workspaceId: await createTeamWorkspace(u.id, "Outreach"), userId: u.id, role: "owner" };
  });

  test("outbound keys carry the prefix; inbound keys never do", async () => {
    const { stageKey } = await import("./pipeline");
    assert.equal(stageKey("Booked a call", [], "outbound"), "outbound_booked_a_call");
    assert.equal(stageKey("Contacted", ["outbound_contacted"], "outbound"), "outbound_contacted_2");
    assert.equal(stageKey("Outbound call", []), "in_outbound_call");
  });

  test("a prospect starts on the outbound board, walks it, and hands off to the first inbound stage", async () => {
    const { createLead, moveStage, handOffLead } = await import("./ops/deals");
    const { getPipeline } = await import("./pipeline");
    const { nextStage, lifecycle } = await import("./stages");
    const { getDeal } = await import("./data");
    const { db, schema } = await import("./db");

    const p = await getPipeline(O);
    assert.equal(nextStage(p, "outbound_followed_up"), "outbound_replied");
    assert.equal(nextStage(p, "outbound_replied"), "new", "the last outbound stage hands off to the first inbound one");
    assert.equal(nextStage(p, "negotiation"), "won");
    assert.deepEqual(keys(lifecycle(p, "outbound")), ["outbound_researched", "outbound_contacted", "outbound_followed_up", "outbound_replied", "new"]);

    const lead = await createLead(O, { title: "Cold: Dental clinic", track: "outbound" });
    assert.equal(lead.stage, "outbound_researched");
    assert.equal(lead.origin, "outbound");
    await moveStage(O, lead.id, "outbound_replied");
    await handOffLead(O, lead.id);
    const after = await getDeal(O, lead.id);
    assert.equal(after?.stage, "new");
    assert.equal(after?.origin, "outbound", "origin never changes");
    await assert.rejects(() => handOffLead(O, lead.id), /already in the pipeline/);

    const acts = await (await db(O)).select().from(schema.activities).where(and(eq(schema.activities.dealId, lead.id), eq(schema.activities.workspaceId, O.workspaceId)));
    assert.ok(acts.some((a) => a.body.startsWith("Moved to pipeline: Replied → New")));

    // An inbound lead has inbound origin, even with no track given.
    assert.equal((await createLead(O, { title: "Inbound site" })).origin, "inbound");
  });

  test("dealsIn: inbound and outbound split open, and value stays inbound", async () => {
    const { createLead } = await import("./ops/deals");
    const { listDeals } = await import("./data");
    const prospect = await createLead(O, { title: "Cold: Gym", track: "outbound", budgetMax: 900000 });
    const inbound = await listDeals(O, "inbound");
    const outbound = await listDeals(O, "outbound");
    const open = await listDeals(O, "open");
    assert.ok(!inbound.some((d) => d.id === prospect.id));
    assert.ok(outbound.some((d) => d.id === prospect.id));
    assert.ok(outbound.every((d) => d.stage.startsWith("outbound_")));
    assert.ok(open.some((d) => d.id === prospect.id), "open still holds prospects, for follow-ups");
    assert.equal(open.length, inbound.length + outbound.length);

    // Quiet for two months: an inbound lead would show as gone cold, a prospect doesn't.
    const { db, schema } = await import("./db");
    const old = new Date(Date.now() - 60 * 86_400_000);
    await (await db(O)).update(schema.deals).set({ lastContactAt: old, createdAt: old }).where(and(eq(schema.deals.id, prospect.id), eq(schema.deals.workspaceId, O.workspaceId)));
    const { getHome } = await import("./data");
    const home = await getHome(O, "2026-12-12");
    assert.ok(home.pipeline.every((s) => !s.stage.startsWith("outbound_")), "the home strip is the inbound board");
    // A quiet prospect isn't "gone cold".
    assert.ok(!home.followUps.some((f) => f.deal.id === prospect.id));
  });

  test("outbound stages are edited within their own track", async () => {
    const p = await import("./pipeline");
    const { createLead } = await import("./ops/deals");
    const { getDeal } = await import("./data");
    const { stagesOf } = await import("./stages");

    const key = await p.addStage(O, "Booked a call", undefined, "outbound");
    assert.equal(key, "outbound_booked_a_call");
    let pipeline = await p.getPipeline(O);
    assert.equal(stagesOf(pipeline, "outbound").at(-1)?.key, key);
    assert.equal(stagesOf(pipeline, "outbound").at(-1)?.weight, 0);
    await assert.rejects(() => p.updateStage(O, key, { chance: 40 }), /no chance to win/);

    // Shifting stays inside the track: the first outbound stage can't go earlier.
    await p.shiftStage(O, "outbound_researched", -1);
    pipeline = await p.getPipeline(O);
    assert.equal(stagesOf(pipeline, "outbound")[0].key, "outbound_researched");
    assert.equal(stagesOf(pipeline, "inbound")[0].key, "new");

    // A prospect's stage can only be removed into another outbound stage.
    const lead = await createLead(O, { title: "Cold: Bakery", stage: "outbound_contacted" });
    await assert.rejects(() => p.removeStage(O, "outbound_contacted", "new"), /same track/);
    assert.equal(await p.removeStage(O, "outbound_contacted", "outbound_followed_up"), 1);
    assert.equal((await getDeal(O, lead.id))?.stage, "outbound_followed_up");

    // Each track keeps one stage.
    for (const k of ["outbound_followed_up", "outbound_replied", key]) await p.removeStage(O, k, "outbound_researched");
    await assert.rejects(() => p.removeStage(O, "outbound_researched", "new"), /at least one outbound stage/);
  });

  test("a workspace that edited its stages before outbound existed gets the outbound defaults", async () => {
    const { db, schema } = await import("./db");
    const { createTeamWorkspace } = await import("./team");
    const { getPipeline, addStage } = await import("./pipeline");
    const { DEFAULT_INBOUND, DEFAULT_CLOSED, DEFAULT_OUTBOUND, stagesOf } = await import("./stages");
    const sys = await db("system");
    const [u] = await sys.insert(schema.users).values({ email: "legacy@pipeline.test", name: "Legacy", passwordHash: "x" }).returning();
    const L: TenantScope = { workspaceId: await createTeamWorkspace(u.id, "Legacy"), userId: u.id, role: "owner" };
    // Rows as P4.3 wrote them: inbound and closed only.
    await (await db(L))
      .insert(schema.pipelineStages)
      .values([...DEFAULT_INBOUND, ...DEFAULT_CLOSED].map((s, position) => ({ workspaceId: L.workspaceId, key: s.key, label: s.label, kind: s.kind, chance: Math.round(s.weight * 100), position })));
    assert.deepEqual(keys(stagesOf(await getPipeline(L), "outbound")), keys(DEFAULT_OUTBOUND));
    // The first edit writes them as rows, after the existing ones.
    await addStage(L, "Contract sent");
    const rows = await (await db(L)).select().from(schema.pipelineStages).where(eq(schema.pipelineStages.workspaceId, L.workspaceId));
    assert.equal(rows.filter((r) => r.key.startsWith("outbound_")).length, DEFAULT_OUTBOUND.length);
  });
});

describe("process stages", () => {
  test("editing a process after a project started leaves the project's stages working", async () => {
    const { db, schema } = await import("./db");
    const { instantiateProject, enterStage } = await import("./project-process");
    const d = await db(A);
    const [tpl] = await d.insert(schema.processTemplates).values({ workspaceId: A.workspaceId, ownerId: A.userId, name: "Website", kind: "client" }).returning();
    const [brief, build] = await d
      .insert(schema.templateStages)
      .values([
        { workspaceId: A.workspaceId, templateId: tpl.id, name: "Brief", position: 0 },
        { workspaceId: A.workspaceId, templateId: tpl.id, name: "Build", position: 1 },
      ])
      .returning();
    await d.insert(schema.templateStageTasks).values({ workspaceId: A.workspaceId, stageId: build.id, title: "Set up hosting", position: 0 });
    const project = await instantiateProject(A, { name: "Riad site", kind: "client", templateId: tpl.id });

    // Change the process: rename one stage, delete the other, add a new one.
    await d.update(schema.templateStages).set({ name: "Kick-off" }).where(and(eq(schema.templateStages.id, brief.id), eq(schema.templateStages.workspaceId, A.workspaceId)));
    await d.delete(schema.templateStages).where(and(eq(schema.templateStages.id, build.id), eq(schema.templateStages.workspaceId, A.workspaceId)));
    await d.insert(schema.templateStages).values({ workspaceId: A.workspaceId, templateId: tpl.id, name: "Launch", position: 2 });

    // The running project keeps its own copy, and moves along it.
    const own = await d.select().from(schema.projectStages).where(and(eq(schema.projectStages.projectId, project.id), eq(schema.projectStages.workspaceId, A.workspaceId)));
    assert.deepEqual(own.sort((x, y) => x.position - y.position).map((s) => s.name), ["Brief", "Build"]);
    const current = (await d.query.projects.findFirst({ where: and(eq(schema.projects.id, project.id), eq(schema.projects.workspaceId, A.workspaceId)) }))!;
    const next = own.find((s) => s.name === "Build")!;
    const { moved } = await enterStage(current, next.id, A.userId);
    assert.equal(moved, true);
    const after = await d.query.projects.findFirst({ where: and(eq(schema.projects.id, project.id), eq(schema.projects.workspaceId, A.workspaceId)) });
    assert.equal(after?.currentStageId, next.id);

    // A new project gets the process as it is now.
    const fresh = await instantiateProject(A, { name: "Hotel site", kind: "client", templateId: tpl.id });
    const freshStages = await d.select().from(schema.projectStages).where(and(eq(schema.projectStages.projectId, fresh.id), eq(schema.projectStages.workspaceId, A.workspaceId)));
    assert.deepEqual(freshStages.sort((x, y) => x.position - y.position).map((s) => s.name), ["Kick-off", "Launch"]);
  });
});

describe("first client", () => {
  test("only a workspace's first won lead is its first client (the buddy's lifetime moment)", async () => {
    const { db, schema } = await import("./db");
    const { createTeamWorkspace } = await import("./team");
    const { createLead, moveStage } = await import("./ops/deals");
    const sys = await db("system");
    const [u] = await sys.insert(schema.users).values({ email: "first@client.test", name: "First", passwordHash: "x" }).returning();
    const C: TenantScope = { workspaceId: await createTeamWorkspace(u.id, "Cedar"), userId: u.id, role: "owner" };
    const one = await createLead(C, { title: "Bakery site", stage: "proposal" });
    const two = await createLead(C, { title: "Gym app", stage: "proposal" });
    assert.equal((await moveStage(C, one.id, "won")).hint?.firstClient, true);
    assert.equal((await moveStage(C, two.id, "won")).hint?.firstClient, undefined);
  });
});
