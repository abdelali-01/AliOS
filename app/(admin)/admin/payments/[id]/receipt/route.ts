import { NextResponse, type NextRequest } from "next/server";
import { requirePlatformAdmin } from "@/lib/auth";
import { checkoutForAdmin, receiptOf } from "@/lib/checkout";

// A payment's receipt (P5.4), for platform admins only. Served from here, never
// a bucket link: receipts are private.
export async function GET(_request: NextRequest, ctx: RouteContext<"/admin/payments/[id]/receipt">) {
  await requirePlatformAdmin();
  const { id } = await ctx.params;
  let file;
  try {
    file = await receiptOf(await checkoutForAdmin(id));
  } catch {
    file = null;
  }
  if (!file) return new NextResponse("Not found", { status: 404 });
  return new NextResponse(Buffer.from(file.body), {
    headers: {
      "Content-Type": file.type,
      "Content-Disposition": "inline",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      // An image or a PDF only: nothing in it may run scripts on our origin.
      "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
    },
  });
}
