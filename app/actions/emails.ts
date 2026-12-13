"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { setReminderEmails, userFromToken } from "@/lib/email/unsubscribe";

// Trial and founder-price reminder emails, on or off (lib/email/unsubscribe.ts).
// From the unsubscribe page the signed token in the link says who; nobody is
// signed in there. From Settings → Account it's the session.

function tokenUser(formData: FormData) {
  const token = String(formData.get("token") ?? "");
  const userId = userFromToken(token);
  if (!userId) redirect("/unsubscribe/invalid");
  return { token, userId };
}

export async function stopRemindersByLink(formData: FormData) {
  const { token, userId } = tokenUser(formData);
  await setReminderEmails(userId, false);
  redirect(`/unsubscribe/${token}?done=off`);
}

export async function restartRemindersByLink(formData: FormData) {
  const { token, userId } = tokenUser(formData);
  await setReminderEmails(userId, true);
  redirect(`/unsubscribe/${token}?done=on`);
}

/** Settings → Account. */
export async function setMyReminderEmails(formData: FormData) {
  const user = await requireUser();
  await setReminderEmails(user.id, formData.get("on") === "1");
  revalidatePath("/settings/account");
}
