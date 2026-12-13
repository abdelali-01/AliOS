// Gives an account a console role (P7.1, P7.7), so it can open /admin.
//   npm run admin:grant -- founder@example.com --owner   (the first owner)
//   npm run admin:grant -- someone@example.com           (an admin)
//   npm run admin:grant -- someone@example.com --revoke
// After the first owner, owners manage roles from the console's Admins page.
// Uses DATABASE_URL when set (production), else the local embedded database.
// The account must exist: sign up first.
import { setPlatformAdmin } from "../lib/platform-admin";

async function main() {
  const email = process.argv[2];
  const revoke = process.argv.includes("--revoke");
  const role = revoke ? null : process.argv.includes("--owner") ? "owner" : "admin";
  if (!email || email.startsWith("--")) {
    console.error("Usage: npm run admin:grant -- <email> [--owner | --revoke]");
    process.exit(1);
  }
  const found = await setPlatformAdmin(email, role);
  console.log(found ? (role ? `${email} is now a platform ${role}.` : `${email} is no longer a platform admin.`) : `No account with the email ${email}.`);
  process.exit(found ? 0 : 1);
}
main();
