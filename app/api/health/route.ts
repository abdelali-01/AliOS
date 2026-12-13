import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

// Health check for container platforms and uptime monitors.
// GET /api/health answers without touching the database, so a sleeping Neon
// never makes the container look dead. GET /api/health?db=1 also runs
// `select 1`, which the deploy workflow uses before moving traffic to a new
// revision. Nothing about the app or its data is returned.
export async function GET(request: Request) {
  const headers = { "Cache-Control": "no-store" };
  if (new URL(request.url).searchParams.get("db") !== "1") {
    return Response.json({ ok: true }, { headers });
  }
  try {
    // No table is read, so there is no workspace to scope to.
    await (await db()).execute(sql`select 1`);
    return Response.json({ ok: true, db: true }, { headers });
  } catch {
    return Response.json({ ok: false, db: false }, { status: 503, headers });
  }
}
