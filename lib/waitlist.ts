import "server-only";
import { db, schema } from "./db";
import { adminAction, type AdminActor } from "./admin-audit";
import { OpError } from "./ops/errors";
import { t } from "./i18n";
import { EMAIL, emailsIn } from "./emails-in";

export { emailsIn };

// The mystore waitlist, as far as AliOS needs it (P5.3): emails that earn a
// 30-day trial instead of 7. The list itself lives in mystore (its database and
// Google Sheet); AliOS keeps a copy of the emails, imported from a CSV export.
// The trial length is decided by the database when someone creates their first
// workspace (migration 0015), so an email must be imported before that.

/** Adds emails to the waitlist copy. Returns how many were new. */
// scoped: waitlist_emails belongs to the service, not to a workspace
export async function addWaitlistEmails(emails: string[], source = "mystore") {
  const clean = [...new Set(emails.map((e) => e.trim().toLowerCase()).filter((e) => EMAIL.test(e)))];
  if (!clean.length) return 0;
  const d = await db("system");
  const added = await d
    .insert(schema.waitlistEmails)
    .values(clean.map((email) => ({ email, source })))
    .onConflictDoNothing()
    .returning({ email: schema.waitlistEmails.email });
  return added.length;
}

/**
 * The console's CSV import (P7.10): every email in the file, added once, logged
 * as waitlist.import with how many were found and added.
 */
export async function importWaitlistCsv(actor: AdminActor, text: string, source: string) {
  const emails = emailsIn(text);
  if (emails.length === 0) throw new OpError(t("admin.waitlistImport.errors.empty"));
  const src = source.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{1,39}$/.test(src)) throw new OpError(t("admin.waitlistImport.errors.source"));
  const added = await addWaitlistEmails(emails, src);
  await adminAction(actor, { action: "waitlist.import", detail: { source: src, found: emails.length, added } }, async () => {});
  return { found: emails.length, added };
}
