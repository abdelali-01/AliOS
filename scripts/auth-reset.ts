/**
 * Last-resort account recovery, for whoever can run commands on the server.
 *
 *   npm run auth:reset -- --password          choose a new password
 *   npm run auth:reset -- --2fa               turn off 2FA; the next sign-in sets it up again
 *   npm run auth:reset -- --revoke-sessions   sign out every device
 *
 * Every reset also signs out all devices, revokes every AI token and removes
 * every passkey, because this is what you run when someone else may have got
 * in. Add --keep-passkeys or --keep-tokens if you're only locked out yourself.
 *
 * Flags can be combined. Uses DATABASE_URL, or the embedded database in .data/
 * (stop `npm run dev` first: the embedded database allows one process at a time).
 */
import { randomBytes, scryptSync } from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";
import { eq, isNull, sql } from "drizzle-orm";
import * as schema from "../lib/db/schema";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const args = new Set(process.argv.slice(2));
const wantPassword = args.has("--password");
const want2fa = args.has("--2fa");
const wantRevoke = args.has("--revoke-sessions");

if (!wantPassword && !want2fa && !wantRevoke) {
  console.log("Usage: npm run auth:reset -- [--password] [--2fa] [--revoke-sessions] [--keep-passkeys] [--keep-tokens]");
  process.exit(1);
}

// Same format as lib/crypto.ts (which is server-only and can't be imported here).
function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString("base64")}$${scryptSync(password, salt, 64).toString("base64")}`;
}

/** Reads a line from the terminal without echoing it. */
function askHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    const stdin = process.stdin;
    process.stdout.write(question);
    let value = "";
    const onData = (chunk: Buffer) => {
      for (const char of chunk.toString("utf8")) {
        if (char === "\r" || char === "\n") {
          stdin.setRawMode?.(false);
          stdin.pause();
          stdin.off("data", onData);
          process.stdout.write("\n");
          resolve(value);
          return;
        }
        if (char === "\u0003") process.exit(130); // Ctrl+C
        if (char === "\u007f" || char === "\b") value = value.slice(0, -1);
        else value += char;
      }
    };
    stdin.setRawMode?.(true);
    stdin.resume();
    stdin.on("data", onData);
  });
}

async function openDb() {
  if (process.env.DATABASE_URL) {
    const postgres = (await import("postgres")).default;
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const sql = postgres(process.env.DATABASE_URL, { prepare: false });
    return { d: drizzle(sql, { schema }), close: () => sql.end() };
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const pg = new PGlite(path.join(process.cwd(), ".data", "pglite"));
  const d = drizzle({ client: pg, schema });
  await migrate(d, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  return { d, close: () => pg.close() };
}

async function main() {
  const { d, close } = await openDb();
  try {
    const [user] = await d.select().from(schema.users).limit(1);
    if (!user) {
      console.log("No account yet. Open AliOS to create one.");
      return;
    }
    console.log(`Account: ${user.name} <${user.email}>`);

    if (wantPassword) {
      const first = await askHidden("New password (10+ characters): ");
      if (first.length < 10) throw new Error("Use at least 10 characters.");
      const again = await askHidden("Type it again: ");
      if (first !== again) throw new Error("The two passwords don't match.");
      await d.update(schema.users).set({ passwordHash: hashPassword(first) }).where(eq(schema.users.id, user.id));
      console.log("✓ Password changed.");
    }
    if (want2fa) {
      await d.update(schema.users).set({ totpSecret: null, totpEnabled: false, totpLastStep: null }).where(eq(schema.users.id, user.id));
      console.log("✓ Two-factor turned off. Sign in with your password to set up a new phone.");
    }
    // Any reset signs every device out; so does --revoke-sessions on its own.
    await d.update(schema.authSessions).set({ revokedAt: new Date() }).where(isNull(schema.authSessions.revokedAt));
    // Half-finished sign-ins from before this reset stop working.
    await d.update(schema.users).set({ authEpoch: sql`${schema.users.authEpoch} + 1` }).where(eq(schema.users.id, user.id));
    await d.delete(schema.authThrottle);
    if (!args.has("--keep-tokens")) {
      await d.update(schema.apiTokens).set({ revokedAt: new Date() }).where(isNull(schema.apiTokens.revokedAt));
      await d.delete(schema.oauthCodes);
      console.log("✓ Every AI token is revoked. Connect your assistants again.");
    }
    if (!args.has("--keep-passkeys")) {
      await d.delete(schema.passkeys);
      console.log("✓ Every passkey is removed. Add yours again under Settings → Security.");
    }
    await d.insert(schema.authEvents).values({
      userId: user.id,
      type: wantPassword ? "password_reset" : want2fa ? "totp_reset" : "session_revoked",
      meta: { via: "command line" },
    });
    console.log("✓ Every device is signed out.");
  } finally {
    await close();
  }
}

main().catch((err) => {
  console.error(`✗ ${err instanceof Error ? err.message : err}`);
  process.exit(1);
});
