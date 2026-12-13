import { NextResponse, type NextRequest } from "next/server";
import { currentScopeOrNull } from "@/lib/auth";
import { getAttachment } from "@/lib/data-attachments";
import { downloadUrl } from "@/lib/storage";

// Opens an uploaded file for its owner: a redirect to a link signed just now on
// the bucket that holds it (AliOS storage or the workspace's own), good for ten
// minutes. Pages only ever link here, never to a bucket itself.
// ?dl=1 saves it; ?v=thumb returns its small WebP, when it has one.
export async function GET(request: NextRequest, ctx: RouteContext<"/api/files/[id]">) {
  const signedIn = await currentScopeOrNull();
  if (!signedIn) return new NextResponse("Sign in to open this file.", { status: 401 });
  const { scope } = signedIn;
  const { id } = await ctx.params;
  const file = await getAttachment(scope, id);
  if (!file || file.deletedAt) return new NextResponse("Not found", { status: 404 });
  const params = request.nextUrl.searchParams;
  let target: string;
  try {
    target = await downloadUrl(file, { name: file.name, download: params.has("dl"), thumb: params.get("v") === "thumb" });
  } catch {
    return new NextResponse("File storage isn't available right now.", { status: 503 });
  }
  // The signed link outlives this redirect by a few minutes, so the browser may reuse it briefly, never longer.
  return NextResponse.redirect(target, { status: 302, headers: { "Cache-Control": "private, max-age=300" } });
}
