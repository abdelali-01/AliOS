import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { currentScopeOrNull } from "@/lib/auth";
import { membershipOf } from "@/lib/workspaces";
import { isLogoImage } from "@/lib/blocks";
import { db, schema } from "@/lib/db";

// A workspace's logo (P4.1), for the switcher: only to its members.
export async function GET(_request: NextRequest, ctx: RouteContext<"/api/logo/[id]">) {
  const signedIn = await currentScopeOrNull();
  if (!signedIn) return new NextResponse("Sign in", { status: 401 });
  const { id } = await ctx.params;
  const ws = await membershipOf(signedIn.user.id, id);
  if (!ws) return new NextResponse("Not found", { status: 404 });
  const d = await db({ workspaceId: ws.id, userId: signedIn.user.id, role: ws.role });
  const [row] = await d.select({ logo: schema.settings.logo }).from(schema.settings).where(eq(schema.settings.workspaceId, ws.id));
  if (!row || !isLogoImage(row.logo)) return new NextResponse("Not found", { status: 404 });
  const [head, data] = row.logo.split(",");
  return new NextResponse(Buffer.from(data, "base64"), {
    headers: { "Content-Type": head.slice(5, head.indexOf(";")), "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff" },
  });
}
