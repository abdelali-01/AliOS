/**
 * Self-check for the AliOS MCP endpoint: connects as a client, lists tools,
 * calls the read tools, round-trips a document and a task, checks search/fetch,
 * and checks a bad token fails. Run it against the demo, never your real data:
 *
 *   ALIOS_TOKEN=alios_… ALIOS_MCP_URL=http://localhost:3310/api/mcp npm run mcp:smoke
 *
 * ALIOS_TOKEN should allow read, write and delete. With ALIOS_READ_TOKEN (read
 * only) it also checks that such a token lists no write tools.
 * It writes one draft document ("Smoke test") on the first lead it finds, and
 * adds then deletes one task.
 */
import { strict as assert } from "node:assert";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

const url = new URL(process.env.ALIOS_MCP_URL ?? "http://localhost:3310/api/mcp");
const token = process.env.ALIOS_TOKEN;
if (!token) throw new Error("Set ALIOS_TOKEN to a token from Settings → AI connections.");

type TextResult = { content: { type: string; text?: string }[]; isError?: boolean; structuredContent?: unknown };
const textOf = (r: TextResult) => r.content.map((c) => c.text ?? "").join("\n");

async function connect(t: string) {
  const client = new Client({ name: "alios-smoke", version: "2.0.0" });
  await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: { Authorization: `Bearer ${t}` } } }));
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = (await client.callTool({ name, arguments: args })) as TextResult;
    assert.ok(!r.isError, `${name}: ${textOf(r)}`);
    return r;
  };
  return { client, call };
}

const { client, call } = await connect(token);
const { tools } = await client.listTools();
const names = tools.map((t) => t.name).sort();
console.error(`tools (${names.length}): ${names.join(", ")}`);
for (const expected of [
  "alios_get_overview",
  "alios_search_leads",
  "alios_get_lead",
  "alios_update_lead",
  "alios_log_meeting",
  "alios_list_tasks",
  "alios_complete_task",
  "alios_delete_task",
  "alios_list_projects",
  "alios_get_plan",
  "alios_list_time",
  "alios_create_document",
  "alios_save_script",
  "search",
  "fetch",
]) {
  assert.ok(names.includes(expected), `missing tool ${expected} (does the token allow read, write and delete?)`);
}
assert.ok(!names.some((n) => n.includes("vault")), "the vault must not be exposed");

const { prompts } = await client.listPrompts();
console.error(`prompts: ${prompts.map((p) => p.name).join(", ")}`);

const overview = await call("alios_get_overview");
console.error(`overview: ${textOf(overview).split("\n").length} lines`);
await call("alios_list_projects");
await call("alios_get_plan");
await call("alios_list_time");

const search = await call("alios_search_leads", { scope: "all", limit: 3, response_format: "json" });
const page = search.structuredContent as { total: number; leads: { id: string; title: string }[] };
console.error(`leads: ${page.total} total, first: ${page.leads[0]?.title}`);

if (page.leads.length) {
  const lead = page.leads[0];
  await call("alios_get_lead", { lead_id: lead.id });

  const list = await call("alios_list_templates", { kind: "proposal" });
  const templateId = textOf(list).match(/\(([0-9a-f-]{36})\)/)?.[1];
  assert.ok(templateId, "there should be a proposal template");
  const filled = await call("alios_get_template", { template_id: templateId, lead_id: lead.id });
  assert.ok(!/\{\{\s*(client\.name|project\.title|budget)\s*\}\}/.test(textOf(filled)), "template placeholders should be filled");
  console.error("template filled for the lead");

  const md = "# Smoke test\n\nWritten by **mcp-smoke**.\n\n- one\n- two";
  const created = await call("alios_create_document", { lead_id: lead.id, title: "Smoke test", kind: "other", language: "en", markdown: md });
  const docId = textOf(created).match(/document ([0-9a-f-]{36})/)?.[1];
  assert.ok(docId, "create_document should return the id");
  const read = await call("alios_get_document", { document_id: docId });
  assert.ok(textOf(read).includes("Written by **mcp-smoke**."), "document should round-trip as Markdown");
  const stale = (await client.callTool({ name: "alios_update_document", arguments: { document_id: docId, markdown: "# Changed", expected_version: 7 } })) as TextResult;
  assert.equal(stale.isError, true, "a stale expected_version should be refused");
  console.error(`document round-trip ok (${docId})`);

  // A task's whole life: add, plan, complete, delete.
  const added = await call("alios_add_task", { title: "Smoke test task", lead_id: lead.id, due_date: "2030-01-01" });
  const taskId = textOf(added).match(/\(([0-9a-f-]{36})\)/)?.[1];
  assert.ok(taskId, "add_task should return the id");
  await call("alios_update_task", { task_id: taskId, priority: "high", planned_on: "2030-01-01" });
  await call("alios_complete_task", { task_id: taskId });
  const done = await call("alios_list_tasks", { view: "done", lead_id: lead.id, response_format: "json" });
  assert.ok((done.structuredContent as { tasks: { id: string }[] }).tasks.some((t) => t.id === taskId), "the completed task should be listed as done");
  await call("alios_delete_task", { task_id: taskId });
  console.error("task add, update, complete, delete ok");

  // ChatGPT's pair.
  const found = await call("search", { query: lead.title.slice(0, 20) });
  const results = (JSON.parse(textOf(found)) as { results: { id: string }[] }).results;
  assert.ok(results.some((r) => r.id === `lead:${lead.id}`), "search should find the lead");
  const fetched = JSON.parse(textOf(await call("fetch", { id: `lead:${lead.id}` }))) as { id: string; text: string; url: string };
  assert.ok(fetched.text.includes(lead.title) && fetched.url.startsWith("http"), "fetch should return the lead's text and link");
  console.error("search and fetch ok");
}

await call("alios_list_content", { status: "published", limit: 3 });

// The weekly content pipeline: a scored idea, partial links, a rejection, What wins and signals.
{
  const run = `smoke-${Date.now().toString(36)}`;
  const idea = await call("alios_add_content_idea", {
    title: "Smoke: wech howa SaaS?",
    hook: "9ra had l video 9bel ma tkhalles chi freelancer",
    format: "Carousel",
    audience: "business_owners",
    rotation: "wech",
    angle: "decoder",
    hook_type: "their question",
    source: "comment",
    score: 84,
    score_breakdown: { hook: 8, specific: 9, stakes: 7, filmable: 9, fresh: 10 },
    why: "decoders get 2.1× median saves (n=6)",
    proposed_by: "claude",
    run_id: run,
  });
  const ideaId = textOf(idea).match(/\(([0-9a-f-]{36})\)/)?.[1];
  assert.ok(ideaId, "add_content_idea should return the id");
  assert.ok(textOf(idea).includes("Carousel"), "the idea keeps its format");

  const ig = "https://www.instagram.com/reel/SmokeAbC123/";
  await call("alios_update_content", { piece_id: ideaId, links: { Instagram: ig } });
  await call("alios_update_content", { piece_id: ideaId, links: { TikTok: "https://www.tiktok.com/@alios/video/1" } });
  const byLink = await call("alios_list_content", { link: "https://instagram.com/reel/SmokeAbC123?igsh=x", response_format: "json" });
  const items = (byLink.structuredContent as { items: { id: string; links: Record<string, string>; score: number; run_id: string }[] }).items;
  assert.equal(items.length, 1, "the piece should be found by its Instagram link");
  assert.deepEqual(Object.keys(items[0].links).sort(), ["Instagram", "TikTok"], "adding TikTok keeps Instagram");
  assert.equal(items[0].score, 84);
  await call("alios_update_content", { piece_id: ideaId, links: { Instagram: null } });
  const got = textOf(await call("alios_get_content", { piece_id: ideaId }));
  assert.ok(got.includes("## Pipeline") && got.includes(`run_id: ${run}`) && !got.includes(ig), "get_content shows the pipeline fields and the remaining link");
  console.error("idea fields and partial links ok");

  const weak = await call("alios_add_content_idea", { title: "Smoke: too generic", proposed_by: "claude", run_id: run, score: 41 });
  const weakId = textOf(weak).match(/\(([0-9a-f-]{36})\)/)?.[1];
  await call("alios_update_content", { piece_id: weakId, status: "rejected", rejected_reason: "Too generic, no stakes" });
  const runList = (await call("alios_list_content", { run_id: run, response_format: "json" })).structuredContent as { items: { id: string }[] };
  assert.deepEqual(runList.items.map((i) => i.id), [ideaId], "rejected pieces are left out by default");
  const rejectedList = (await call("alios_list_content", { run_id: run, status: "rejected", response_format: "json" })).structuredContent as { items: { id: string }[] };
  assert.deepEqual(rejectedList.items.map((i) => i.id), [weakId], "status=rejected returns them");
  console.error("rejected ideas ok");

  await call("alios_save_what_wins", {
    window_start: "2026-07-27",
    window_end: "2026-10-25",
    posts_analyzed: 38,
    baseline: { share_rate: 0.012, save_rate: 0.018, hold: 0.41 },
    summary_md: "## The short version\n\n**Decoders** win on saves. Story-time hooks lose people early.\n\n- Make two decoders a week\n- Stop story-time openers",
    findings: [
      { dimension: "angle", value: "decoder", metric: "save_rate", group_median: 0.038, lift: 2.1, n: 6, confidence: "medium", verdict: "make_more", note: "Strongest with business owners", example_piece_ids: [ideaId] },
      { dimension: "hook_type", value: "number first", metric: "share_rate", lift: 1.6, n: 5, confidence: "low", verdict: "test" },
      { dimension: "hook_type", value: "story time", metric: "hold", lift: 0.7, n: 4, confidence: "medium", verdict: "stop", note: "Viewers leave before the point" },
    ],
  });
  const wins = textOf(await call("alios_get_what_wins"));
  assert.ok(wins.includes("2.1× median saves") && wins.includes("## Make more"), "get_what_wins returns the current snapshot");
  console.error("what wins ok");

  const signals = [
    { text: "Ch7al ydir site e-commerce?", kind: "question", source: "ig_comment", piece_id: ideaId, external_id: `${run}-1`, times_seen: 4, seen_on: "2026-10-24" },
    { text: "Wordpress khir men Next.js l client sghir", kind: "objection", source: "ig_comment", external_id: `${run}-2`, times_seen: 2 },
  ];
  const first = textOf(await call("alios_add_signals", { signals }));
  assert.ok(first.startsWith("2 added, 0 skipped"), first);
  const again = textOf(await call("alios_add_signals", { signals }));
  assert.ok(again.startsWith("0 added, 2 skipped"), "a repeated external_id is skipped");
  const listed = (await call("alios_list_signals", { status: "new", response_format: "json" })).structuredContent as { items: { id: string; text: string }[] };
  const objection = listed.items.find((s) => s.text.startsWith("Wordpress"));
  assert.ok(objection, "list_signals returns the new signals");
  await call("alios_update_signal", { signal_id: objection.id, used_in_piece_id: ideaId });
  console.error("signals ok");
}

const invalid = (await client.callTool({ name: "alios_get_lead", arguments: { lead_id: "nope" } })) as TextResult;
assert.equal(invalid.isError, true, "an invalid id should be rejected");
await client.close();

// A read-only token lists no tool that changes anything.
if (process.env.ALIOS_READ_TOKEN) {
  const ro = await connect(process.env.ALIOS_READ_TOKEN);
  const roNames = (await ro.client.listTools()).tools.map((t) => t.name);
  const writes = roNames.filter((n) => /_(create|add|update|move|log|save|complete|delete|set)_/.test(n));
  assert.deepEqual(writes, [], `a read-only token should not see ${writes.join(", ")}`);
  assert.ok(roNames.includes("alios_get_lead"), "a read-only token still reads");
  await ro.client.close();
  console.error(`read-only token ok (${roNames.length} tools)`);
}

// A wrong token must be refused before any tool runs.
const bad = await fetch(url, {
  method: "POST",
  headers: { Authorization: "Bearer alios_wrong_token_wrong_token_wrong_token", "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
});
assert.equal(bad.status, 401, "a wrong token should get 401");

console.error("MCP smoke test passed");
