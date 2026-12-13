import { before, test } from "node:test";
import assert from "node:assert/strict";
import type { TenantScope } from "../scope";

// A throwaway in-memory database with every migration applied. Set before the db module loads.
process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;

let addIdea: typeof import("./documents").addIdea;
let getPieceRow: typeof import("./documents").getPieceRow;
let updatePiece: typeof import("./content").updatePiece;
let listContent: typeof import("../data-content").listContent;
let saveWinsSnapshot: typeof import("./wins").saveWinsSnapshot;
let getWinsSnapshot: typeof import("./wins").getWinsSnapshot;
let addSignals: typeof import("./signals").addSignals;
let listSignals: typeof import("./signals").listSignals;
let owner: TenantScope;

before(async () => {
  const { db, schema } = await import("../db");
  ({ addIdea, getPieceRow } = await import("./documents"));
  ({ updatePiece } = await import("./content"));
  ({ listContent } = await import("../data-content"));
  ({ saveWinsSnapshot, getWinsSnapshot } = await import("./wins"));
  ({ addSignals, listSignals } = await import("./signals"));
  const d = await db();
  const [user] = await d.insert(schema.users).values({ email: "pipeline@test.local", name: "Test", passwordHash: "x" }).returning();
  const { createPersonalWorkspace } = await import("../workspaces");
  owner = { workspaceId: await createPersonalWorkspace(d, user.id), userId: user.id };
});

test("dating an edited piece schedules it and undating sends it back, as in the app", async () => {
  const piece = await addIdea(owner, { title: "Dated" });
  await updatePiece(owner, piece.id, { status: "edited" });
  await updatePiece(owner, piece.id, { scheduledFor: "2030-01-15" });
  assert.equal((await getPieceRow(owner, piece.id))!.status, "scheduled");
  await updatePiece(owner, piece.id, { scheduledFor: null });
  assert.equal((await getPieceRow(owner, piece.id))!.status, "edited");
});

test("a status given outright wins over the date rule", async () => {
  const piece = await addIdea(owner, { title: "Explicit" });
  await updatePiece(owner, piece.id, { status: "edited", scheduledFor: "2030-01-15" });
  const row = await getPieceRow(owner, piece.id);
  assert.equal(row!.status, "edited");
  assert.equal(row!.scheduledFor, "2030-01-15");
});

test("links merge per platform: set one, add another, remove with null", async () => {
  const piece = await addIdea(owner, { title: "Links" });
  await updatePiece(owner, piece.id, { links: { Instagram: "https://www.instagram.com/reel/AbC123/" } });
  let row = await getPieceRow(owner, piece.id);
  assert.deepEqual(row!.links, { Instagram: "https://www.instagram.com/reel/AbC123/" });
  assert.deepEqual(row!.platforms, ["Instagram"], "a link puts the piece on that platform");

  await updatePiece(owner, piece.id, { links: { TikTok: "https://www.tiktok.com/@me/video/1" } });
  row = await getPieceRow(owner, piece.id);
  assert.deepEqual(row!.links, { Instagram: "https://www.instagram.com/reel/AbC123/", TikTok: "https://www.tiktok.com/@me/video/1" });

  await updatePiece(owner, piece.id, { links: { Instagram: null } });
  row = await getPieceRow(owner, piece.id);
  assert.deepEqual(row!.links, { TikTok: "https://www.tiktok.com/@me/video/1" });
});

test("captions merge the same way", async () => {
  const piece = await addIdea(owner, { title: "Captions" });
  await updatePiece(owner, piece.id, { captions: { Instagram: "IG caption" } });
  await updatePiece(owner, piece.id, { captions: { LinkedIn: "LI caption" } });
  let row = await getPieceRow(owner, piece.id);
  assert.deepEqual(row!.captions, { Instagram: "IG caption", LinkedIn: "LI caption" });
  await updatePiece(owner, piece.id, { captions: { Instagram: null } });
  row = await getPieceRow(owner, piece.id);
  assert.deepEqual(row!.captions, { LinkedIn: "LI caption" });
});

test("a piece can be found by its link, however the URL was copied", async () => {
  const piece = await addIdea(owner, { title: "Find me" });
  await updatePiece(owner, piece.id, { links: { Instagram: "https://www.instagram.com/reel/XyZ789/" } });
  const hit = await listContent(owner, { link: "https://instagram.com/reel/XyZ789?igsh=abc" });
  assert.deepEqual(hit.map((p) => p.id), [piece.id]);
  const caseMatters = await listContent(owner, { link: "https://www.instagram.com/reel/xyz789/" });
  assert.equal(caseMatters.length, 0, "Instagram shortcodes are case-sensitive");
});

test("rejected pieces are left out of the list unless asked for", async () => {
  const piece = await addIdea(owner, { title: "Too generic" });
  await updatePiece(owner, piece.id, { status: "rejected", rejectedReason: "No stakes" });
  const row = await getPieceRow(owner, piece.id);
  assert.equal(row!.status, "rejected");
  assert.equal(row!.rejectedReason, "No stakes");
  assert.match(row!.rejectedOn ?? "", /^\d{4}-\d{2}-\d{2}$/);

  assert.ok(!(await listContent(owner)).some((p) => p.id === piece.id), "hidden by default");
  assert.deepEqual((await listContent(owner, { rejected: "only" })).map((p) => p.id), [piece.id]);
  assert.ok((await listContent(owner, { rejected: "include" })).some((p) => p.id === piece.id));

  await updatePiece(owner, piece.id, { status: "idea" });
  const back = await getPieceRow(owner, piece.id);
  assert.equal(back!.rejectedReason, null, "leaving rejected clears the reason");
  assert.equal(back!.rejectedOn, null);
});

test("idea fields round-trip through add, update and get, and null clears them", async () => {
  const fields = {
    format: "Carousel",
    audience: "business_owners",
    rotation: "wech",
    angle: "decoder",
    hookType: "their question",
    source: "comment",
    score: 84,
    scoreBreakdown: { hook: 8, specific: 9, stakes: 7, filmable: 9, fresh: 10 },
    why: "decoders get 2.1× median saves (n=6)",
    proposedBy: "claude",
    runId: "2026-W44",
  };
  const piece = await addIdea(owner, { title: "Wech howa SaaS?", ...fields });
  let row = await getPieceRow(owner, piece.id);
  for (const [k, v] of Object.entries(fields)) assert.deepEqual(row![k as keyof typeof row], v, k);

  await updatePiece(owner, piece.id, { score: 91, durationSec: 42, angle: null });
  row = await getPieceRow(owner, piece.id);
  assert.equal(row!.score, 91);
  assert.equal(row!.durationSec, 42);
  assert.equal(row!.angle, null);
  assert.equal(row!.runId, "2026-W44", "fields not given stay");

  const listed = await listContent(owner, { proposedBy: "claude", runId: "2026-W44", minScore: 90, audience: "business_owners" });
  assert.deepEqual(listed.map((p) => p.id), [piece.id]);

  await assert.rejects(updatePiece(owner, piece.id, { rotation: "when" }), /rotation must be one of/);
  await assert.rejects(updatePiece(owner, piece.id, { score: 101 }), /0 to 100/);
});

test("a What wins snapshot saves with its findings and becomes current", async () => {
  const example = await addIdea(owner, { title: "Decoder example" });
  const first = await saveWinsSnapshot(owner, {
    windowStart: "2026-07-01",
    windowEnd: "2026-09-30",
    postsAnalyzed: 30,
    baseline: { save_rate: 0.018 },
    findings: [],
  });
  const second = await saveWinsSnapshot(owner, {
    windowStart: "2026-07-27",
    windowEnd: "2026-10-25",
    postsAnalyzed: 38,
    baseline: { share_rate: 0.012, save_rate: 0.018, hold: 0.41 },
    summaryMd: "Decoders win on saves.",
    findings: [
      { dimension: "angle", value: "decoder", metric: "save_rate", groupMedian: 0.038, lift: 2.1, n: 6, confidence: "medium", verdict: "make_more", examplePieceIds: [example.id] },
      { dimension: "hook_type", value: "story time", metric: "hold", lift: 0.7, n: 4, confidence: "low", verdict: "stop" },
    ],
  });
  assert.deepEqual(second.dropped, []);

  const current = await getWinsSnapshot(owner);
  assert.equal(current!.snapshot.id, second.snapshot.id);
  assert.equal(current!.snapshot.postsAnalyzed, 38);
  assert.deepEqual(current!.snapshot.baseline, { share_rate: 0.012, save_rate: 0.018, hold: 0.41 });
  assert.equal(current!.findings.length, 2);
  assert.equal(current!.findings[0].value, "decoder");
  assert.ok(Math.abs(current!.findings[0].lift - 2.1) < 1e-6);
  assert.deepEqual(current!.findings[0].examplePieceIds, [example.id]);
  assert.deepEqual(current!.pieces.map((p) => p.title), ["Decoder example"]);

  const old = await getWinsSnapshot(owner, { id: first.snapshot.id });
  assert.equal(old!.snapshot.postsAnalyzed, 30, "older snapshots stay as history");
  assert.equal(await getWinsSnapshot(owner, { date: "2000-01-01" }), null);
});

test("signals skip rows whose source + external_id is already saved", async () => {
  const first = await addSignals(owner, [
    { text: "Ch7al ydir site e-commerce?", kind: "question", source: "ig_comment", externalId: "c-1" },
    { text: "Wach Next.js mli7 l SEO?", kind: "question", source: "ig_comment", externalId: "c-2" },
  ]);
  assert.equal(first.added.length, 2);
  assert.equal(first.skipped, 0);

  const again = await addSignals(owner, [
    { text: "Ch7al ydir site e-commerce?", kind: "question", source: "ig_comment", externalId: "c-1" },
    { text: "Same id, other source", kind: "question", source: "ig_dm", externalId: "c-1" },
    { text: "No id at all", kind: "pain", source: "other" },
  ]);
  assert.equal(again.added.length, 2);
  assert.equal(again.skipped, 1);

  const { total } = await listSignals(owner, { source: "ig_comment" });
  assert.equal(total, 2, "no duplicate row was inserted");
});
