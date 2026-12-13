import "server-only";
import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { and, desc, eq, ilike, or } from "drizzle-orm";
import { db, schema } from "../../db";
import { searchDeals } from "../../data";
import { searchProjects } from "../../data-projects";
import { listAllAttachments } from "../../data-attachments";
import { contentHref, dealHref, documentHref, projectHref } from "../../routes";
import { leadMarkdown } from "./leads";
import { projectMarkdown } from "./projects";
import { documentMarkdown } from "./documents";
import { pieceMarkdown } from "./content";
import { fileMarkdown } from "./files";
import { READ, link, type McpContext } from "../shared";

// The two tools ChatGPT's search and deep research expect from a connector:
// `search` returns ids, `fetch` returns one record's full text. Ids carry their
// kind ("lead:…", "project:…") so fetch knows where to look. Results are JSON
// in a single text item, as OpenAI's spec asks.

type Kind = "lead" | "project" | "document" | "content" | "file";

const asText = (value: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(value) }] });

export function registerSearchTools(server: McpServer, ctx: McpContext) {
  const { scope } = ctx;

  server.registerTool(
    "search",
    {
      title: "Search AliOS",
      description: `Search everything in AliOS at once (leads, projects, documents, content pieces, uploaded files) by name. Returns ids to pass to fetch.

In Claude, the alios_* tools give richer results; this one suits a quick lookup across kinds.`,
      inputSchema: z.strictObject({ query: z.string().min(1).max(100) }),
      annotations: READ,
    },
    async ({ query }) => {
      const q = query.trim();
      const d = await db(scope);
      const [leads, projects, docs, pieces, files] = await Promise.all([
        searchDeals(scope, q),
        searchProjects(scope, q),
        d
          .select({ id: schema.documents.id, title: schema.documents.title, dealId: schema.documents.dealId })
          .from(schema.documents)
          .where(and(eq(schema.documents.workspaceId, scope.workspaceId), ilike(schema.documents.title, `%${q}%`)))
          .orderBy(desc(schema.documents.updatedAt))
          .limit(6),
        d
          .select({ id: schema.contentPieces.id, title: schema.contentPieces.title })
          .from(schema.contentPieces)
          .where(and(eq(schema.contentPieces.workspaceId, scope.workspaceId), or(ilike(schema.contentPieces.title, `%${q}%`), ilike(schema.contentPieces.hook, `%${q}%`))))
          .orderBy(desc(schema.contentPieces.updatedAt))
          .limit(6),
        listAllAttachments(scope, { q }),
      ]);
      const results = [
        ...leads.map((l) => ({ id: `lead:${l.id}`, title: `Lead: ${l.title}`, url: link(dealHref(l.id)) })),
        ...projects.map((p) => ({ id: `project:${p.id}`, title: `Project: ${p.name}${p.clientName ? ` (${p.clientName})` : ""}`, url: link(projectHref(p.id)) })),
        ...docs.map((x) => ({ id: `document:${x.id}`, title: `Document: ${x.title}`, url: link(documentHref(x.dealId, x.id)) })),
        ...pieces.map((p) => ({ id: `content:${p.id}`, title: `Content: ${p.title}`, url: link(contentHref(p.id)) })),
        ...files.slice(0, 6).map((f) => ({ id: `file:${f.id}`, title: `File: ${f.name} (${f.ownerTitle})`, url: link("/") })),
      ];
      return asText({ results });
    },
  );

  server.registerTool(
    "fetch",
    {
      title: "Fetch a record",
      description: "The full text of one result from search: a lead's dossier, a project with its stages and tasks, a document, a content script, or a file's text.",
      inputSchema: z.strictObject({ id: z.string().regex(/^(lead|project|document|content|file):[0-9a-f-]{36}$/i, "Use an id from search, like lead:…") }),
      annotations: READ,
    },
    async ({ id }) => {
      const [kind, uuid] = id.split(":") as [Kind, string];
      const found =
        kind === "lead" ? await leadMarkdown(scope, uuid)
        : kind === "project" ? await projectMarkdown(scope, uuid)
        : kind === "document" ? await documentMarkdown(scope, uuid)
        : kind === "content" ? await pieceMarkdown(scope, uuid)
        : await fileMarkdown(scope, uuid);
      if (!found) throw new Error(`Nothing found for ${id}. Search again.`);
      return asText({ id, title: found.title, text: found.markdown, url: found.url ?? link("/"), metadata: { kind } });
    },
  );
}
