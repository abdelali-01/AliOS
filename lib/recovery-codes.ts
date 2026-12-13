import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, count, eq, isNull } from "drizzle-orm";
import { db, schema } from "./db";

const { recoveryCodes } = schema;

export const RECOVERY_CODE_COUNT = 10;
// No 0/O, 1/I: these get copied by hand from paper.
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function newCode() {
  const chars = [...randomBytes(16)].map((b) => ALPHABET[b % ALPHABET.length]).join("");
  return chars.match(/.{4}/g)!.join("-");
}

/** Forgives case, spaces and dashes: it was probably typed from a printout. */
function hashCode(raw: string) {
  const clean = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return createHash("sha256").update(clean).digest("hex");
}

/** Replaces every code with a new set, and returns them in plain text: the only time they exist. */
export async function createRecoveryCodes(userId: string) {
  const codes = Array.from({ length: RECOVERY_CODE_COUNT }, newCode);
  const d = await db();
  await d.transaction(async (tx) => {
    await tx.delete(recoveryCodes).where(eq(recoveryCodes.userId, userId));
    await tx.insert(recoveryCodes).values(codes.map((c) => ({ userId, codeHash: hashCode(c) })));
  });
  return codes;
}

/** Uses up a code. One atomic update, so the same code can't win twice. */
export async function consumeRecoveryCode(userId: string, raw: string) {
  if (!raw.trim()) return false;
  const d = await db();
  const used = await d
    .update(recoveryCodes)
    .set({ usedAt: new Date() })
    .where(and(eq(recoveryCodes.userId, userId), eq(recoveryCodes.codeHash, hashCode(raw)), isNull(recoveryCodes.usedAt)))
    .returning({ id: recoveryCodes.id });
  return used.length > 0;
}

export async function countRecoveryCodes(userId: string) {
  const d = await db();
  const [row] = await d
    .select({ n: count() })
    .from(recoveryCodes)
    .where(and(eq(recoveryCodes.userId, userId), isNull(recoveryCodes.usedAt)));
  return row.n;
}
