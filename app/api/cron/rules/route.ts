import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { and, asc, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { runRuleSweep } from "@/lib/rules/run";
import { workspaceLocked } from "@/lib/lockout";
import { purgeDeletedFiles } from "@/lib/data-attachments";
import { continuePendingMoves } from "@/lib/storage-move";
import { purgeDeletedWorkspaces } from "@/lib/workspace-lifecycle";
import { purgeOAuthLeftovers } from "@/lib/oauth";
import { purgeExpiredAttempts } from "@/lib/throttle";
import { reconcileCheckouts } from "@/lib/checkout";
import { sendLifecycleEmails } from "@/lib/lifecycle";

// Checks every workspace's time and number rules (deadlines, schedules, budget,
// MRR), and removes deleted files any clean-up missed. Call it from any scheduler with "Authorization: Bearer $CRON_SECRET";
// Vercel Cron sends that header for you when CRON_SECRET is set.
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "Set CRON_SECRET to enable this endpoint." }, { status: 503 });
  const token = request.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1] ?? "";
  // Compare digests, so the check takes the same time whatever the token.
  const digest = (v: string) => createHash("sha256").update(v).digest();
  if (!timingSafeEqual(digest(token), digest(secret))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const d = await db();
  // One sweep per workspace, acting as its owner (who also gets any notification).
  const owners = await d
    .selectDistinctOn([schema.memberships.workspaceId], { workspaceId: schema.memberships.workspaceId, userId: schema.memberships.userId, role: schema.memberships.role })
    .from(schema.memberships)
    // Deleted workspaces (waiting to be erased) run no rules.
    .innerJoin(schema.workspaces, and(eq(schema.workspaces.id, schema.memberships.workspaceId), isNull(schema.workspaces.deletedAt)))
    .where(eq(schema.memberships.role, "owner"))
    .orderBy(schema.memberships.workspaceId, asc(schema.memberships.createdAt));
  // A locked workspace changes nothing until it pays (P5.8); its writes would fail anyway.
  for (const scope of owners) if (!(await workspaceLocked(scope))) await runRuleSweep(scope);
  const purgedFiles = await purgeDeletedFiles();
  // Files moving into or out of a workspace's own bucket carry on, even with nobody watching.
  const movingStorage = await continuePendingMoves();
  // Team workspaces deleted over 30 days ago are erased, files and all.
  const purgedWorkspaces = await purgeDeletedWorkspaces();
  await purgeExpiredAttempts();
  await purgeOAuthLeftovers();
  // Card payments whose person never came back are asked about; stale checkouts expire (P5.4).
  const checkouts = await reconcileCheckouts();
  // Trial-ending, founder-deadline and locked emails, each once per person (launch B8).
  const emails = await sendLifecycleEmails();
  return NextResponse.json({ ok: true, workspaces: owners.length, purgedFiles, purgedWorkspaces, movingStorage, checkouts, emails }, { headers: { "Cache-Control": "no-store" } });
}
