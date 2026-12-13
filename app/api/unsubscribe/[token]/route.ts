import { setReminderEmails, userFromToken } from "@/lib/email/unsubscribe";

// One-click unsubscribe (RFC 8058): mail apps POST here from the email's
// List-Unsubscribe header, with no cookie. Only POST changes anything, so link
// scanners that open URLs can't unsubscribe anyone; people who click the link
// in the email land on /unsubscribe/<token> and confirm there.
export async function POST(_req: Request, ctx: RouteContext<"/api/unsubscribe/[token]">) {
  const { token } = await ctx.params;
  const userId = userFromToken(token);
  if (!userId) return new Response(null, { status: 404 });
  await setReminderEmails(userId, false);
  return new Response(null, { status: 200 });
}
