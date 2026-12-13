import "server-only";
import type { TenantScope } from "../../scope";
import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { getPiece, listContent } from "../../data-content";
import { formatDay } from "../../dates";
import {
  AUDIENCES,
  CTA_TYPES,
  CTA_TYPE_VALUES,
  DM_CTA_TYPES,
  FORMATS,
  HOOK_STYLES,
  IDEA_SOURCES,
  PIECE_STATUSES,
  PIECE_STATUS_LABEL,
  PLATFORMS,
  PROPOSERS,
  REJECTED,
  RESOURCE_KIND_VALUES,
  ROTATIONS,
  TRIGGER_TOOL_VALUES,
  compactNumber,
  ctaType,
  formatSeconds,
  readiness,
  spokenSeconds,
  type PieceStatus,
} from "../../content";
import { contentHref } from "../../routes";
import * as ops from "../../ops/documents";
import * as contentOps from "../../ops/content";
import * as resourceOps from "../../ops/resources";
import { ADD, EDIT, READ, UNDO_HINT, auditor, isoDate, json, link, stageNamer, text, uuid, type McpContext } from "../shared";

/** The pipeline's fields on a piece (the Ideas log). Every one is optional; null clears it on update. */
const ideaShape = {
  audience: z.enum(AUDIENCES).nullable().optional().describe("Who it's for: developers | business_owners | both"),
  rotation: z
    .enum(ROTATIONS)
    .nullable()
    .optional()
    .describe("The pillar of the 8-post rotation: wech (what) | kifach (how) | 3lach (why) | chkoun (who)"),
  angle: z.string().max(60).nullable().optional().describe("The angle, e.g. 'decoder', 'myth-buster', 'objection handler', 'roadmap', 'tier list', 'remix the winner'"),
  hook_type: z
    .string()
    .max(60)
    .nullable()
    .optional()
    .describe("The kind of hook, e.g. 'name-drop', 'their question', 'number first', 'story time', 'two groups', 'contrarian'"),
  source: z
    .enum(IDEA_SOURCES)
    .nullable()
    .optional()
    .describe("Where the idea came from: winner_remix | comment | dm | objection | trend | calendar | own"),
  source_signal_id: uuid().nullable().optional().describe("The audience signal it came from (an id from alios_list_signals)"),
  score: z.number().int().min(0).max(100).nullable().optional().describe("Overall score, 0 to 100"),
  score_breakdown: z
    .record(z.string().max(40), z.number())
    .nullable()
    .optional()
    .describe('Score per criterion, e.g. {"hook":8,"specific":9,"stakes":7,"filmable":9,"fresh":10}'),
  why: z.string().max(1000).nullable().optional().describe('The evidence, e.g. "decoders get 2.1× median saves (n=6)"'),
  proposed_by: z.enum(PROPOSERS).nullable().optional().describe('Who proposed it: "claude" for the pipeline, "me" for the user\'s own ideas'),
  run_id: z.string().max(40).nullable().optional().describe("The weekly run that proposed it, e.g. '2026-W44'"),
  duration_sec: z.number().int().min(0).max(36_000).nullable().optional().describe("Final video length in seconds, to turn watch time into a percentage"),
};

type IdeaInput = { [K in keyof typeof ideaShape]?: z.infer<(typeof ideaShape)[K]> };

/** MCP names to column names. Fields left out stay undefined, so they don't change. */
const ideaFields = (i: IdeaInput): contentOps.IdeaFields => ({
  audience: i.audience,
  rotation: i.rotation,
  angle: i.angle,
  hookType: i.hook_type,
  source: i.source,
  sourceSignalId: i.source_signal_id,
  score: i.score,
  scoreBreakdown: i.score_breakdown,
  why: i.why,
  proposedBy: i.proposed_by,
  runId: i.run_id,
  durationSec: i.duration_sec,
});

/** One content piece with its script, CTAs, publishing and stats as Markdown, or null when it isn't the owner's. */
export async function pieceMarkdown(scope: TenantScope, pieceId: string) {
  const stageName = await stageNamer(scope);
  const found = await getPiece(scope, pieceId);
  if (!found) return null;
  const { piece, stats, leads, ctas, hooks } = found;
  const L = [
    `# ${piece.title}`,
    `id: ${piece.id}. ${PIECE_STATUS_LABEL[piece.status as PieceStatus] ?? piece.status}. ${piece.format} in ${piece.language}. Pillar: ${piece.pillar ?? "none"}.${piece.series ? ` Series: ${piece.series}.` : ""}`,
  ];
  if (piece.status === REJECTED) L.push(`Rejected${piece.rejectedOn ? ` on ${piece.rejectedOn}` : ""}${piece.rejectedReason ? `: ${piece.rejectedReason}` : "."}`);
  if (hooks.length > 1) L.push("", "## Hook variants", ...hooks.map((h) => `- ${h.chosen ? "(chosen) " : ""}${h.text}${h.style ? ` [${h.style}]` : ""}`));
  else if (piece.hook) L.push(`Hook idea: ${piece.hook}`);
  L.push("", `## Script (about ${formatSeconds(spokenSeconds(piece.scriptHook, piece.scriptBody, piece.scriptCta))})`);
  L.push(`**Hook:** ${piece.scriptHook ?? "(empty)"}`, "", `**Body:**\n${piece.scriptBody ?? "(empty)"}`, "", `**Call to action:** ${piece.scriptCta ?? "(empty)"}`);
  if (ctas.length) {
    L.push("", "## Calls to action");
    for (const c of ctas) {
      const bits = [
        c.keyword && `keyword "${c.keyword}"`,
        c.resource && `hands out "${c.resource.title}" (${c.resource.id})`,
        c.targetUrl && `link ${c.targetUrl}`,
        DM_CTA_TYPES.includes(c.type) && (c.flowReady ? "automation ready" : "automation NOT set up"),
      ].filter(Boolean);
      L.push(`- ${c.isPrimary ? "(main) " : ""}${ctaType(c.type).label} (${c.type})${bits.length ? `: ${bits.join(", ")}` : ""}`);
      if (c.spoken) L.push(`  - Said: ${c.spoken}`);
      if (c.dmReply) L.push(`  - DM reply: ${c.dmReply}`);
      const n = Object.entries(c.counts ?? {}).filter(([, v]) => v);
      if (n.length) L.push(`  - Results: ${n.map(([k, v]) => `${v} ${k}`).join(", ")}`);
    }
  }
  const pub = [
    piece.platforms.length > 0 && `Platforms: ${piece.platforms.join(", ")}`,
    piece.scheduledFor && `Scheduled: ${piece.scheduledFor}${piece.scheduledTime ? ` ${piece.scheduledTime}` : ""}`,
    piece.publishedOn && `Published: ${piece.publishedOn}`,
    piece.audio && `Audio: ${piece.audio}`,
    piece.collab && `Collab: ${piece.collab}`,
  ].filter(Boolean);
  if (pub.length) L.push("", "## Publishing", ...pub.map((x) => `- ${x}`));
  const links = Object.entries(piece.links).filter(([, v]) => v);
  if (links.length) L.push("", "## Links", ...links.map(([p, url]) => `- ${p}: ${url}`));
  if (piece.captionMode === "per_platform") {
    const caps = Object.entries(piece.captions).filter(([, v]) => v);
    if (caps.length) L.push("", "## Captions", ...caps.map(([p, c]) => `**${p}:**\n${c}`));
  } else if (piece.caption) L.push("", "## Caption", piece.caption);
  const ready = readiness(piece, ctas);
  if (ready.missing.length && piece.status !== "published") L.push("", `Still missing before posting: ${ready.missing.map((m) => m.label).join(", ")}.`);
  if (stats.length) {
    L.push("", "## Stats");
    for (const s of stats) L.push(`- ${s.platform}: ${s.views} views, ${s.likes} likes, ${s.comments} comments, ${s.saves} saves, ${s.shares} shares, ${s.follows} follows`);
  }
  if (leads.length) L.push("", "## Leads it brought", ...leads.map((l) => `- ${l.title} (${stageName(l.stage)})`));
  const pipeline = [
    piece.proposedBy && `proposed_by: ${piece.proposedBy}`,
    piece.runId && `run_id: ${piece.runId}`,
    piece.score != null && `score: ${piece.score}`,
    piece.scoreBreakdown && `score_breakdown: ${JSON.stringify(piece.scoreBreakdown)}`,
    piece.audience && `audience: ${piece.audience}`,
    piece.rotation && `rotation: ${piece.rotation}`,
    piece.angle && `angle: ${piece.angle}`,
    piece.hookType && `hook_type: ${piece.hookType}`,
    piece.source && `source: ${piece.source}`,
    piece.sourceSignalId && `source_signal_id: ${piece.sourceSignalId}`,
    piece.durationSec != null && `duration_sec: ${piece.durationSec}`,
    piece.why && `why: ${piece.why}`,
  ].filter(Boolean);
  if (pipeline.length) L.push("", "## Pipeline", ...pipeline.map((x) => `- ${x}`));
  if (piece.notes) L.push("", "## Notes", piece.notes);
  return { title: piece.title, url: link(contentHref(piece.id)), markdown: L.join("\n") };
}

export function registerContentTools(server: McpServer, ctx: McpContext) {
  const { scope } = ctx;
  const can = (s: string) => ctx.scopes.includes(s as never);

  server.registerTool(
    "alios_list_content",
    {
      title: "List content",
      description: `List content pieces (Reels, Shorts, posts) with status, pillar, format, main CTA, readiness, views, leads, post links and pipeline fields (score, audience, proposed_by, run_id).

Rejected pieces are left out unless status="rejected" (only those) or include_rejected=true.

Examples:
  - "What's ready to film?" -> status="scripted"
  - "My best React posts" -> status="published", pillar="React & Next.js"
  - "Posts that ask for nothing" -> cta_type="none"
  - "Is this Instagram post already matched?" -> link="https://www.instagram.com/reel/ABC123/"
  - "This week's proposed ideas, best first" -> proposed_by="claude", run_id="2026-W44", min_score=70`,
      inputSchema: z.strictObject({
        status: z.enum(PIECE_STATUSES).optional().describe(`One of: ${PIECE_STATUSES.join(", ")}. "rejected" returns only rejected pieces.`),
        include_rejected: z.boolean().default(false).describe("Also return rejected pieces (they're left out by default)"),
        pillar: z.string().max(80).optional(),
        query: z.string().max(100).optional().describe("Text to match in the title, hooks, script, caption or CTA keywords"),
        format: z.enum(FORMATS).optional(),
        platform: z.enum(PLATFORMS).optional(),
        cta_type: z.enum([...CTA_TYPE_VALUES, "none"]).optional().describe("Pieces with a CTA of this type, or 'none' for pieces asking for nothing"),
        series: z.string().max(80).optional(),
        link: z
          .string()
          .max(500)
          .optional()
          .describe("A post URL: returns the pieces with that link on any platform. Query string, trailing slash and www. are ignored."),
        audience: z.enum(AUDIENCES).optional(),
        proposed_by: z.enum(PROPOSERS).optional().describe('"claude" for ideas the pipeline proposed, "me" for the user\'s own'),
        run_id: z.string().max(40).optional().describe("Only ideas from this weekly run, e.g. '2026-W44'"),
        min_score: z.number().int().min(0).max(100).optional(),
        limit: z.number().int().min(1).max(50).default(20),
        offset: z.number().int().min(0).default(0),
        response_format: z.enum(["markdown", "json"]).default("markdown"),
      }),
      annotations: READ,
    },
    async ({ status, include_rejected, pillar, query, format, platform, cta_type, series, link: postUrl, audience, proposed_by, run_id, min_score, limit, offset, response_format }) => {
      const rejected = status === REJECTED ? "only" : include_rejected ? "include" : "exclude";
      const all = (
        await listContent(scope, { q: query, format, platform, cta: cta_type, series, rejected, link: postUrl, audience, proposedBy: proposed_by, runId: run_id, minScore: min_score })
      ).filter(
        (p) => (!status || p.status === status) && (!pillar || p.pillar?.toLowerCase() === pillar.toLowerCase()),
      );
      const items = all.slice(offset, offset + limit).map((p) => ({
        id: p.id,
        title: p.title,
        hook: p.scriptHook || p.hook,
        status: p.status,
        format: p.format,
        pillar: p.pillar,
        series: p.series,
        platforms: p.platforms,
        scheduled_for: p.scheduledFor,
        scheduled_time: p.scheduledTime,
        published_on: p.publishedOn,
        main_cta: p.mainCta,
        ready: `${p.ready.done}/${p.ready.total}`,
        views: p.views,
        leads: p.leads,
        links: p.links,
        score: p.score,
        audience: p.audience,
        proposed_by: p.proposedBy,
        run_id: p.runId,
        ...(p.status === REJECTED ? { rejected_on: p.rejectedOn, rejected_reason: p.rejectedReason } : {}),
      }));
      const nextOffset = offset + items.length;
      const page = { total: all.length, count: items.length, offset, items, has_more: all.length > nextOffset, ...(all.length > nextOffset ? { next_offset: nextOffset } : {}) };
      if (response_format === "json") return json(page);
      if (!items.length) return text("No content matches. Try without filters.");
      const lines = [`# Content`, `Showing ${items.length} of ${all.length}.`, ""];
      for (const p of items) {
        lines.push(
          `- **${p.title}** (${p.id}): ${PIECE_STATUS_LABEL[p.status as PieceStatus] ?? p.status}${p.rejected_reason ? ` (${p.rejected_reason})` : ""}, ${p.format}${p.pillar ? `, ${p.pillar}` : ""}${p.platforms.length ? `, ${p.platforms.join("/")}` : ""}${p.published_on ? `, published ${formatDay(p.published_on)}` : p.scheduled_for ? `, scheduled ${formatDay(p.scheduled_for)}${p.scheduled_time ? ` ${p.scheduled_time}` : ""}` : ""}${p.main_cta ? `, CTA ${p.main_cta.keyword ? `"${p.main_cta.keyword}"` : p.main_cta.type}` : ""}${p.views ? `, ${compactNumber(p.views)} views` : ""}${p.leads ? `, ${p.leads} leads` : ""}${p.score != null ? `, score ${p.score}` : ""}${p.audience ? `, for ${p.audience}` : ""}${p.proposed_by ? `, by ${p.proposed_by}` : ""}${p.run_id ? `, run ${p.run_id}` : ""}`,
        );
        const links = Object.entries(p.links).filter(([, v]) => v);
        if (links.length) lines.push(`  - Links: ${links.map(([k, v]) => `${k} ${v}`).join(", ")}`);
      }
      if (page.has_more) lines.push("", `More: call again with offset=${nextOffset}.`);
      return text(lines.join("\n"));
    },
  );

  server.registerTool(
    "alios_get_content",
    {
      title: "Get a content piece",
      description:
        "Read one content piece: hooks, the full script, its calls to action (keywords, lead magnets, DM replies, automation state), caption, publishing details and post links, what's still missing, stats per platform, the leads it brought, and its pipeline fields (score, audience, rotation, angle, hook type, source, why, proposed_by, run_id, duration). A rejected piece also shows when and why.",
      inputSchema: z.strictObject({ piece_id: uuid() }),
      annotations: READ,
    },
    async ({ piece_id }) => {
      const found = await pieceMarkdown(scope, piece_id);
      if (!found) throw new Error("Content piece not found. Use alios_list_content for ids.");
      return text(found.markdown);
    },
  );

  server.registerTool(
    "alios_list_resources",
    {
      title: "List lead magnets",
      description: "List the lead magnets (guides, templates, links) that CTAs hand out, with the posts that use them, their keywords and the leads those posts brought.",
      inputSchema: z.strictObject({ include_archived: z.boolean().default(false) }),
      annotations: READ,
    },
    async ({ include_archived }) => {
      const rows = await resourceOps.listResources(scope, { archived: include_archived });
      if (!rows.length) return text("No lead magnets yet. Add one with alios_add_resource.");
      return text(
        rows
          .map(
            (r) =>
              `- **${r.title}** (${r.id}): ${r.kind}${r.url ? `, ${r.url}` : ""}${r.files ? `, ${r.files} file(s)` : ""}; used in ${r.pieces.length} post(s)${r.keywords.length ? ` with ${r.keywords.map((k) => `"${k}"`).join(", ")}` : ""}${r.leads ? `; ${r.leads} leads` : ""}${r.archivedAt ? " (archived)" : ""}`,
          )
          .join("\n"),
      );
    },
  );

  if (!can("write")) return;

  server.registerTool(
    "alios_add_content_idea",
    {
      title: "Add a content idea",
      description: `Save a new content idea to the inbox. Returns its id, which alios_save_script can use to write the script.

The pipeline fields (score, audience, rotation, angle, hook_type, source, why, run_id…) are optional. proposed_by defaults to "me": the weekly pipeline must pass proposed_by="claude" so the idea shows in the Ideas log.

Example (pipeline): {title:"Wech howa SaaS?", hook:"9ra had l video 9bel ma tkhalles chi freelancer", format:"Carousel", audience:"business_owners", rotation:"wech", angle:"decoder", hook_type:"their question", source:"comment", score:84, score_breakdown:{"hook":8,"specific":9,"stakes":7,"filmable":9,"fresh":10}, why:"decoders get 2.1× median saves (n=6)", proposed_by:"claude", run_id:"2026-W44"}`,
      inputSchema: z.strictObject({
        title: z.string().min(1).max(200),
        hook: z.string().max(300).optional(),
        pillar: z.string().max(80).optional().describe("e.g. 'React & Next.js', 'Freelancing', 'Career', 'Tools', 'Behind the scenes'"),
        format: z.enum(FORMATS).default("Reel").describe(`One of: ${FORMATS.join(", ")}. Defaults to Reel.`),
        ...ideaShape,
      }),
      annotations: ADD,
    },
    async ({ title, hook, pillar, format, ...idea }) => {
      const fields = { ...ideaFields(idea), proposedBy: idea.proposed_by ?? "me" };
      await contentOps.checkIdeaFields(scope, fields);
      const piece = await ops.addIdea(scope, { title, hook, pillar, format, ...fields });
      if (hook) await contentOps.addHook(scope, piece.id, { text: hook }, true).catch(() => null);
      await auditor(ctx, "alios_add_content_idea").created("content", piece, `Idea: ${title}`);
      return text(`Idea saved: "${title}" (${piece.id}), ${format}${piece.proposedBy === "claude" ? ", proposed by claude" : ""}${piece.runId ? `, run ${piece.runId}` : ""}.`);
    },
  );

  server.registerTool(
    "alios_save_script",
    {
      title: "Save a script",
      description: `Write or replace the script of a content piece: hook (first 3 seconds) and body, and optionally the spoken call to action. The previous script is kept as a version, and an idea moves to "Scripted".

The call to action is made of the piece's CTAs (alios_set_ctas). A cta given here becomes the spoken line of the main CTA (a "custom" one is made if there is none). For keywords, lead magnets or DM replies use alios_set_ctas.

For a Reel aim for 45 to 60 seconds spoken (about 110 to 150 words in total).`,
      inputSchema: z.strictObject({
        piece_id: uuid(),
        hook: z.string().min(1).max(500),
        body: z.string().min(1).max(5000),
        cta: z.string().min(1).max(500).optional(),
      }),
      // Each call keeps the previous script as a new version.
      annotations: ADD,
    },
    async ({ piece_id, hook, body, cta }) => {
      const current = await ops.getPieceRow(scope, piece_id);
      if (!current) throw new Error("Content piece not found. Use alios_list_content for ids.");
      const before = await ops.saveScript(scope, piece_id, { scriptHook: hook, scriptBody: body, scriptCta: current.scriptCta });
      await contentOps.syncChosenHook(scope, piece_id, hook, current.scriptHook);
      if (cta) {
        const ctas = await contentOps.listCtas(piece_id);
        const main = ctas.find((c) => c.isPrimary) ?? ctas[0];
        if (main) await contentOps.updateCta(scope, main.id, { ...main, type: main.type as contentOps.CtaInput["type"], spoken: cta, counts: undefined });
        else await contentOps.addCta(scope, piece_id, { type: "custom", spoken: cta, isPrimary: true });
      }
      await auditor(ctx, "alios_save_script").updated("content", before.id, before, `Script for "${before.title}"`);
      const after = await ops.getPieceRow(scope, piece_id);
      return text(`Script saved on "${before.title}" (about ${formatSeconds(spokenSeconds(hook, body, after?.scriptCta))} spoken). Open it in AliOS → Content to film with Read mode. ${UNDO_HINT}`);
    },
  );

  server.registerTool(
    "alios_update_content",
    {
      title: "Update a content piece",
      description: `Change a content piece's details, status, schedule, platforms, caption, post links, production notes or pipeline fields. Only the fields given change.

links and captions are merged into what's saved, per platform (Instagram, TikTok, YouTube Shorts, LinkedIn, Facebook): a platform you pass is set, one you leave out stays as it is, and null removes it. Setting a link also adds that platform to platforms.

caption_mode "shared" uses one caption everywhere (caption); "per_platform" uses captions, one per platform. There are no hashtags.

status "rejected" takes the piece off the board (it's kept, with rejected_reason and the date). Any other status brings it back and clears the reason.

Pipeline fields (audience, rotation, angle, hook_type, source, source_signal_id, score, score_breakdown, why, proposed_by, run_id, duration_sec): set or change them, or pass null to clear one.

Examples:
  - "Schedule it Tuesday 19:00 on IG and TikTok" -> scheduled_for, scheduled_time="19:00", platforms=["Instagram","TikTok"]
  - "It's live, here's the link" -> status="published", links={"Instagram":"https://www.instagram.com/reel/ABC123/"}
  - "Add the TikTok link too" -> links={"TikTok":"https://www.tiktok.com/@me/video/123"} (Instagram stays)
  - "Remove the Instagram link" -> links={"Instagram":null}
  - "Drop this idea, it's too generic" -> status="rejected", rejected_reason="Too generic, no stakes"`,
      inputSchema: z.strictObject({
        piece_id: uuid(),
        title: z.string().min(1).max(200).optional(),
        pillar: z.string().max(80).nullable().optional(),
        series: z.string().max(80).nullable().optional(),
        format: z.enum(FORMATS).optional(),
        status: z.enum(PIECE_STATUSES).optional().describe(`One of: ${PIECE_STATUSES.join(", ")}`),
        rejected_reason: z.string().max(500).nullable().optional().describe('Why it was rejected (with status "rejected")'),
        platforms: z.array(z.enum(PLATFORMS)).max(5).optional(),
        scheduled_for: isoDate().nullable().optional(),
        scheduled_time: z.string().regex(/^\d{2}:\d{2}$/, "Use HH:MM.").nullable().optional(),
        published_on: isoDate().nullable().optional(),
        caption_mode: z.enum(["shared", "per_platform"]).optional(),
        caption: z.string().max(5000).nullable().optional(),
        captions: z
          .partialRecord(z.enum(PLATFORMS), z.string().max(5000).nullable())
          .optional()
          .describe('Caption per platform, merged into the saved ones; null removes one. e.g. {"Instagram":"..."}'),
        links: z
          .partialRecord(z.enum(PLATFORMS), z.string().url().nullable())
          .optional()
          .describe('Post URL per platform, merged into the saved ones; null removes one. e.g. {"Instagram":"https://www.instagram.com/reel/ABC123/"}'),
        audio: z.string().max(300).nullable().optional(),
        on_screen_text: z.string().max(1000).nullable().optional(),
        collab: z.string().max(300).nullable().optional(),
        notes: z.string().max(5000).nullable().optional(),
        ...ideaShape,
      }),
      annotations: EDIT,
    },
    async ({
      piece_id,
      scheduled_for,
      scheduled_time,
      published_on,
      caption_mode,
      on_screen_text,
      captions,
      links,
      rejected_reason,
      audience,
      rotation,
      angle,
      hook_type,
      source,
      source_signal_id,
      score,
      score_breakdown,
      why,
      proposed_by,
      run_id,
      duration_sec,
      ...rest
    }) => {
      const before = await contentOps.updatePiece(scope, piece_id, {
        ...rest,
        ...ideaFields({ audience, rotation, angle, hook_type, source, source_signal_id, score, score_breakdown, why, proposed_by, run_id, duration_sec }),
        rejectedReason: rejected_reason,
        captions: captions as Record<string, string | null> | undefined,
        links: links as Record<string, string | null> | undefined,
        scheduledFor: scheduled_for,
        scheduledTime: scheduled_time,
        publishedOn: published_on,
        captionMode: caption_mode,
        onScreenText: on_screen_text,
      });
      await auditor(ctx, "alios_update_content").updated("content", before.id, before, `Updated "${before.title}"`);
      const after = await ops.getPieceRow(scope, piece_id);
      const linkNote = links && after ? ` Links now: ${Object.keys(after.links).join(", ") || "none"}.` : "";
      return text(`Saved "${rest.title ?? before.title}".${linkNote} ${UNDO_HINT}`);
    },
  );

  const ctaSchema = z.strictObject({
    type: z.enum(CTA_TYPE_VALUES).describe(CTA_TYPES.map((t) => `${t.value}: ${t.label}`).join("; ")),
    keyword: z.string().max(40).optional().describe("The word people comment or DM (comment_keyword, dm)"),
    spoken: z.string().max(500).optional().describe("The line said on camera; the script's call to action is made of these, in order"),
    on_screen: z.string().max(200).optional(),
    in_caption: z.string().max(500).optional(),
    resource_id: uuid().optional().describe("The lead magnet it hands out, from alios_list_resources"),
    target_url: z.string().url().optional(),
    target_piece_id: uuid().optional().describe("For watch_next: the other post"),
    dm_reply: z.string().max(1000).optional().describe("The DM sent back, to paste in Zamili"),
    trigger_tool: z.enum(TRIGGER_TOOL_VALUES).optional().describe("The tool that sends the DM. Defaults to zamili on comment_keyword and dm"),
    flow_ready: z.boolean().optional(),
    primary: z.boolean().optional().describe("The main CTA; the first one is main when none is"),
  });

  server.registerTool(
    "alios_set_ctas",
    {
      title: "Set a piece's calls to action",
      description: `Replace all the calls to action of a content piece, in order (up to 10). A piece can ask for several things: comment a keyword for a guide, follow, save, share…

Example: [{type:"comment_keyword", keyword:"GUIDE", spoken:"Comment GUIDE and I'll send you the checklist", resource_id:"...", dm_reply:"Here it is 👇 ...", primary:true}, {type:"follow", spoken:"Follow for part 2"}]`,
      inputSchema: z.strictObject({ piece_id: uuid(), ctas: z.array(ctaSchema).max(10) }),
      annotations: EDIT,
    },
    async ({ piece_id, ctas }) => {
      const piece = await ops.getPieceRow(scope, piece_id);
      if (!piece) throw new Error("Content piece not found. Use alios_list_content for ids.");
      await contentOps.replaceCtas(
        scope,
        piece_id,
        ctas.map((c) => ({
          type: c.type,
          keyword: c.keyword,
          spoken: c.spoken,
          onScreen: c.on_screen,
          inCaption: c.in_caption,
          resourceId: c.resource_id,
          targetUrl: c.target_url,
          targetPieceId: c.target_piece_id,
          dmReply: c.dm_reply,
          triggerTool: c.trigger_tool,
          flowReady: c.flow_ready ?? false,
          isPrimary: c.primary ?? false,
        })),
      );
      await auditor(ctx, "alios_set_ctas").updated("content", piece.id, piece, `CTAs of "${piece.title}"`);
      return text(`${ctas.length} call${ctas.length === 1 ? "" : "s"} to action set on "${piece.title}". The script's call to action follows them.`);
    },
  );

  server.registerTool(
    "alios_add_hook",
    {
      title: "Add a hook variant",
      description: "Add another way to open a content piece, or save a hook to the bank when no piece_id is given. choose=true makes it the script's hook.",
      inputSchema: z.strictObject({
        piece_id: uuid().optional(),
        text: z.string().min(1).max(500),
        style: z.enum(HOOK_STYLES.map(([v]) => v) as [string, ...string[]]).optional(),
        choose: z.boolean().default(false),
      }),
      annotations: ADD,
    },
    async ({ piece_id, text: hook, style, choose }) => {
      await contentOps.addHook(scope, piece_id ?? null, { text: hook, style }, choose);
      return text(piece_id ? `Hook added${choose ? " and chosen" : ""}.` : "Hook saved to the bank.");
    },
  );

  server.registerTool(
    "alios_log_content_stats",
    {
      title: "Log a post's numbers",
      description: "Record one platform's numbers for a piece at a moment (24h, 7d, 30d or now). They become its current stats and build its growth history.",
      inputSchema: z.strictObject({
        piece_id: uuid(),
        platform: z.enum(PLATFORMS),
        label: z.enum(["24h", "7d", "30d", "custom"]).default("custom"),
        views: z.number().int().min(0).optional(),
        reach: z.number().int().min(0).optional(),
        likes: z.number().int().min(0).optional(),
        comments: z.number().int().min(0).optional(),
        saves: z.number().int().min(0).optional(),
        shares: z.number().int().min(0).optional(),
        follows: z.number().int().min(0).optional(),
        avg_watch_pct: z.number().min(0).max(100).optional(),
      }),
      annotations: ADD,
    },
    async ({ piece_id, platform, label, avg_watch_pct, ...numbers }) => {
      const { piece } = await contentOps.logSnapshot(scope, piece_id, platform, label, { ...numbers, avgWatchPct: avg_watch_pct });
      return text(`Numbers logged for "${piece.title}" on ${platform}.`);
    },
  );

  server.registerTool(
    "alios_add_resource",
    {
      title: "Add a lead magnet",
      description: "Save a lead magnet (a guide, template, checklist…) that CTAs can hand out. Returns its id for alios_set_ctas. Files are uploaded in AliOS.",
      inputSchema: z.strictObject({
        title: z.string().min(1).max(200),
        kind: z.enum(RESOURCE_KIND_VALUES).default("link"),
        url: z.string().url().optional(),
        description: z.string().max(2000).optional(),
      }),
      annotations: ADD,
    },
    async (input) => {
      const r = await resourceOps.createResource(scope, input);
      return text(`Lead magnet "${r.title}" saved (${r.id}).`);
    },
  );
}
