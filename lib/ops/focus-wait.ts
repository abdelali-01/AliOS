import "server-only";
import type { TenantScope } from "../scope";
import { and, desc, eq, isNull } from "drizzle-orm";
import { db, schema } from "../db";
import { getRunningTimer } from "../data-time";
import type { FocusWait, WaitCard } from "../db/schema";
import { OpError } from "./errors";

// Waiting on an AI inside a focus block. Claude Code's hooks open and close a
// wait; the agent doing the work may leave a few cards about it; focus mode
// shows them only when asked. Every one is scoped to its owner.

const { focusWaits } = schema;

/** Cards per wait, at most: more would become the distraction. */
export const MAX_WAIT_CARDS = 3;
export const MAX_QUESTION = 160;
export const MAX_HINT = 200;
export const MAX_ANSWER = 300;
/** A wait no hook closed (a crash, a closed terminal) stops counting after this. */
const STALE_MS = 30 * 60_000;

/** The running focus block, or null: waits only exist inside one. */
async function runningFocus(scope: TenantScope) {
  const r = await getRunningTimer(scope);
  return r && r.mode === "focus" ? r : null;
}

async function latestWait(scope: TenantScope, timeEntryId: string) {
  const d = await db(scope);
  const [w] = await d
    .select()
    .from(focusWaits)
    .where(and(and(eq(focusWaits.workspaceId, scope.workspaceId), eq(focusWaits.ownerId, scope.userId)), eq(focusWaits.timeEntryId, timeEntryId)))
    .orderBy(desc(focusWaits.startedAt))
    .limit(1);
  return w ?? null;
}

const isOpen = (w: FocusWait) => !w.endedAt && Date.now() - w.startedAt.getTime() < STALE_MS;

/** The running block and its latest wait (open or just ended), for focus mode and the agent. */
export async function currentWait(scope: TenantScope) {
  const running = await runningFocus(scope);
  if (!running) return { running: null, wait: null, open: false };
  const wait = await latestWait(scope, running.id);
  return { running, wait, open: !!wait && isOpen(wait) };
}

/**
 * Opens a wait on the running focus block, or keeps the one already open (a
 * follow-up prompt). Null when no focus block is running.
 */
export async function startWait(scope: TenantScope, source: "claude-code" | "manual") {
  const { running, wait, open } = await currentWait(scope);
  if (!running) return null;
  if (wait && open) return { wait, fresh: false, running };
  const d = await db(scope);
  // Close a stale one first, so only one is ever open.
  if (wait && !wait.endedAt) await d.update(focusWaits).set({ endedAt: new Date() }).where(and(eq(focusWaits.id, wait.id), eq(focusWaits.workspaceId, scope.workspaceId)));
  const [created] = await d.insert(focusWaits).values({ workspaceId: scope.workspaceId, ownerId: scope.userId, timeEntryId: running.id, source }).returning();
  return { wait: created, fresh: true, running };
}

/** Closes the open wait, if any. */
export async function endWait(scope: TenantScope) {
  const d = await db(scope);
  const [ended] = await d
    .update(focusWaits)
    .set({ endedAt: new Date() })
    .where(and(and(eq(focusWaits.workspaceId, scope.workspaceId), eq(focusWaits.ownerId, scope.userId)), isNull(focusWaits.endedAt)))
    .returning();
  return ended ?? null;
}

/**
 * Adds the agent's cards to the open wait, opening one if needed. Keeps only
 * what fits under MAX_WAIT_CARDS; returns what was kept and what was dropped.
 */
export async function setWaitCards(scope: TenantScope, cards: WaitCard[]) {
  const started = await startWait(scope, "claude-code");
  if (!started) throw new OpError("No focus block is running, so there is no one waiting. Skip the cards.");
  const { wait } = started;
  const room = Math.max(MAX_WAIT_CARDS - wait.cards.length, 0);
  const kept = cards.slice(0, room).map((c) => ({
    kind: c.kind,
    question: c.question.trim().slice(0, MAX_QUESTION),
    hint: c.hint?.trim().slice(0, MAX_HINT) || null,
    answer: null,
  }));
  if (kept.length) {
    const d = await db(scope);
    await d.update(focusWaits).set({ cards: [...wait.cards, ...kept] }).where(and(eq(focusWaits.id, wait.id), eq(focusWaits.workspaceId, scope.workspaceId)));
  }
  return { kept: kept.length, dropped: cards.length - kept.length, total: wait.cards.length + kept.length };
}

/** Saves the person's one-line answer to a card of a wait on the running block. */
export async function answerWaitCard(scope: TenantScope, waitId: string, index: number, answer: string) {
  const d = await db(scope);
  const w = await d.query.focusWaits.findFirst({ where: and(eq(focusWaits.id, waitId), and(eq(focusWaits.workspaceId, scope.workspaceId), eq(focusWaits.ownerId, scope.userId))) });
  if (!w || !w.cards[index]) throw new OpError("That card is gone.");
  const cards = w.cards.map((c, i) => (i === index ? { ...c, answer: answer.trim().slice(0, MAX_ANSWER) || null } : c));
  await d.update(focusWaits).set({ cards }).where(and(eq(focusWaits.id, w.id), eq(focusWaits.workspaceId, scope.workspaceId)));
}
