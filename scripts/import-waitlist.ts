// Imports the mystore waitlist's emails (P5.3), so they get a 30-day trial.
//   npm run waitlist:import -- waitlist.csv
// The file is the Waitlist tab of the mystore Sheet, downloaded as CSV (any
// file with emails in it works). Uses DATABASE_URL when set, else the local
// embedded database. Importing again only adds new emails.
import { readFileSync } from "node:fs";
import { addWaitlistEmails, emailsIn } from "../lib/waitlist";

async function main() {
  const file = process.argv[2];
  if (!file) {
    console.error("Usage: npm run waitlist:import -- <file.csv>");
    process.exit(1);
  }
  const emails = emailsIn(readFileSync(file, "utf8"));
  const added = await addWaitlistEmails(emails);
  console.log(`${emails.length} emails in the file, ${added} new on the waitlist.`);
  process.exit(0);
}
main();
