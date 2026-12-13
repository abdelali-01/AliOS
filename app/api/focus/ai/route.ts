import { NextResponse, type NextRequest } from "next/server";
import { verifyApiToken } from "@/lib/api-tokens";
import { currentScopeOrNull } from "@/lib/auth";
import { MAX_WAIT_CARDS, currentWait, endWait, startWait } from "@/lib/ops/focus-wait";

// Claude Code's hooks tell focus mode when the agent is busy (UserPromptSubmit)
// and done (Stop), with a token from Settings → AI connections:
//   POST {"event":"busy"|"done"}  Authorization: Bearer alios_…
// On "busy" during a focus block, the reply is hook JSON that asks the agent
// for a few cards about its work (see alios_set_wait_cards). Outside a focus
// block it does nothing. GET is focus mode's poll, with the session cookie.

const NO_STORE = { "Cache-Control": "no-store" };

export async function POST(request: NextRequest) {
  const token = (request.headers.get("authorization") ?? "").match(/^Bearer\s+(\S+)$/i)?.[1];
  const verified = token ? await verifyApiToken(token) : null;
  if (!verified) return NextResponse.json({ error: "Unknown or revoked token" }, { status: 401 });
  if (!verified.scopes.includes("write")) return NextResponse.json({ error: "This token can only read" }, { status: 403 });

  const body = (await request.json().catch(() => ({}))) as { event?: string };
  if (body.event === "done") {
    await endWait(verified.scope);
    return NextResponse.json({}, { headers: NO_STORE });
  }
  if (body.event !== "busy") return NextResponse.json({ error: 'Send {"event":"busy"} or {"event":"done"}' }, { status: 400 });

  const started = await startWait(verified.scope, "claude-code");
  // A follow-up prompt in a wait that already has its cards: nothing to ask.
  if (!started || started.wait.cards.length >= MAX_WAIT_CARDS) return NextResponse.json({}, { headers: NO_STORE });
  const { wait } = started;
  // No task text here: this context can carry more weight than a tool result, and task text can come from anywhere.
  const context = [
    "AliOS: the user is in a focus block and waits while you work. alios_get_running_session shows which task.",
    `If this turn will likely take more than about 2 minutes, call alios_set_wait_cards once, early, with 1 to ${MAX_WAIT_CARDS - wait.cards.length} short cards about what you are doing right now for this task:`,
    "predict (what will happen or break), review (a choice you made, for them to agree or not), plan (what they check or do next), recall (why or what of the task), read (one named file or doc of this task to skim).",
    "Each one answerable in one line in under 2 minutes, no outside material, no trivia. Skip it for quick turns. Before you finish, alios_get_running_session shows their answers; take a disagreement on a review card into account.",
  ].join(" ");
  return NextResponse.json(
    { hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: context } },
    { headers: NO_STORE },
  );
}

export async function GET() {
  const signedIn = await currentScopeOrNull();
  if (!signedIn) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { scope } = signedIn;
  const { wait, open } = await currentWait(scope);
  return NextResponse.json(
    {
      wait: wait && {
        id: wait.id,
        source: wait.source,
        open,
        startedAt: wait.startedAt.toISOString(),
        endedAt: wait.endedAt?.toISOString() ?? null,
        cards: wait.cards,
      },
    },
    { headers: NO_STORE },
  );
}
