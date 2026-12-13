import { NextResponse, type NextRequest } from "next/server";
import { handleSlickpayWebhook } from "@/lib/checkout";

// SlickPay's webhook (P5.4). What it says only tells us which checkout to look
// at: handleSlickpayWebhook reads the invoice from SlickPay before anything
// changes, so a forged or replayed call can't pay for anything. It always
// answers 200 so SlickPay doesn't keep retrying; the cron job catches up on
// anything missed.
export async function POST(request: NextRequest) {
  let body: unknown = {};
  const type = request.headers.get("content-type") ?? "";
  try {
    if (type.includes("application/json")) body = await request.json();
    else if (type.includes("form")) body = Object.fromEntries((await request.formData()).entries());
    else body = JSON.parse((await request.text()) || "{}");
  } catch {
    body = {};
  }
  try {
    const result = await handleSlickpayWebhook(body);
    return NextResponse.json({ ok: true, result }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("SlickPay webhook failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ ok: true, result: "error" }, { headers: { "Cache-Control": "no-store" } });
  }
}
