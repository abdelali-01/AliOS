import "server-only";
import { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import type { McpContext } from "./shared";
import { registerOverviewTool } from "./tools/overview";
import { registerLeadTools } from "./tools/leads";
import { registerTaskTools } from "./tools/tasks";
import { registerProjectTools } from "./tools/projects";
import { registerPlanTools } from "./tools/plan";
import { registerTimeTools } from "./tools/time";
import { registerDocumentTools } from "./tools/documents";
import { registerContentTools } from "./tools/content";
import { registerPipelineTools } from "./tools/pipeline";
import { registerFileTools } from "./tools/files";
import { registerSearchTools } from "./tools/search";

export type { McpContext };

// AliOS over MCP, for Claude (claude.ai, Desktop, Code) and ChatGPT. Every tool
// is scoped to the owner of the access token, and only the tools its scopes
// allow are listed: read always, write and delete when granted. Every change is
// recorded in ai_changes so it can be reviewed and undone. The vault and money
// records are deliberately not exposed for writing.

export function createAliosServer(ctx: McpContext): McpServer {
  const server = new McpServer({ name: "alios-mcp-server", version: "2.0.0" });

  registerOverviewTool(server, ctx);
  registerLeadTools(server, ctx);
  registerTaskTools(server, ctx);
  registerProjectTools(server, ctx);
  registerPlanTools(server, ctx);
  registerTimeTools(server, ctx);
  registerDocumentTools(server, ctx);
  registerContentTools(server, ctx);
  registerPipelineTools(server, ctx);
  registerFileTools(server, ctx);
  registerSearchTools(server, ctx);

  // ---------------- prompts (Claude shows these; ChatGPT ignores them) ----------------

  if (!ctx.scopes.includes("write")) return server;

  server.registerPrompt(
    "alios_write_proposal",
    {
      title: "Write a proposal for a lead",
      description: "Drafts a tailored proposal for one lead and saves it in AliOS.",
      argsSchema: z.object({ lead: z.string().describe("Lead name or id") }),
    },
    async ({ lead }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `Write a proposal for the AliOS lead "${lead}".

1. Find it with alios_search_leads (unless you were given an id), then read it with alios_get_lead: idea, requirements, meetings, decisions, budget, milestones.
   If it lists files labelled Spec or Brief (the client's cahier des charges, their brief), read them with alios_read_file: their words beat a summary.
2. Pick the proposal template in the lead's language with alios_list_templates, and read it filled for the lead with alios_get_template (pass lead_id).
3. Rewrite it for this client: their goals in their words, concrete deliverables from the requirements and meeting notes, what's excluded, the timeline, and the payment schedule. Keep it short and confident; no filler.
4. Save it with alios_create_document (kind "proposal", same language, template_id of the template) and tell me what you changed from the template.`,
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    "alios_write_reel_script",
    {
      title: "Write a Darija Reel script",
      description: "Writes a short-form video script in Algerian Darija (with French/English tech terms) and saves it in AliOS.",
      argsSchema: z.object({ topic: z.string().describe("What the Reel is about") }),
    },
    async ({ topic }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `Write a Reel script about: ${topic}

Style: Algerian Darija written in Latin letters (Arabizi, e.g. "kifach", "ch7al", "9bel"), mixed naturally with the French and English tech words a developer actually says. Short sentences, one idea, direct.
Structure:
- Hook: one punchy line for the first 3 seconds (a surprising claim, a mistake, or a question).
- Body: 3 to 5 short beats, concrete and specific.
- Call to action: one or two asks (comment a keyword for a resource, follow, save, DM for a project).
Length: 45 to 60 seconds spoken (110 to 150 words in total).

Before writing, look at my published content with alios_list_content (status "published") and read the best one with alios_get_content to match my voice.
Then save it: create the idea with alios_add_content_idea (pick a fitting pillar), and save the hook and body with alios_save_script.
Finally set the calls to action with alios_set_ctas: usually a comment_keyword CTA (keyword, spoken line, a DM reply, and resource_id if one of my lead magnets from alios_list_resources fits) plus a follow or save. Add one or two alternative hooks with alios_add_hook.`,
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    "alios_weekly_review",
    {
      title: "Weekly review and plan",
      description: "Reviews the week from your goals, tasks and time, saves the review, and proposes next week's goals.",
      argsSchema: z.object({}),
    },
    async () => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `Run my weekly review in AliOS.

1. Read the plan with alios_get_plan, finished tasks with alios_list_tasks (view "done"), what's still open (view "overdue" and "today"), and this week's time with alios_list_time.
2. Draft wins, misses and lessons from that, concrete and short, and up to three priorities for next week. Show me the draft and wait for my OK.
3. Then save it with alios_save_review, mark finished goals done and carry unfinished ones to next week with alios_update_goal, and add next week's goals with alios_add_goal.`,
          },
        },
      ],
    }),
  );

  return server;
}
