import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { db, schema } from "./db";
import type { EmailTokenPurpose } from "./db/schema";

const { emailTokens } = schema;

/** How long each kind of link stays valid. */
export const TOKEN_MINUTES: Record<EmailTokenPurpose, number> = { verify: 60 * 24 * 2, reset: 30 };

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

/** A new single-use link token. Older unused ones for the same purpose stop working. */
export async function createEmailToken(userId: string, purpose: EmailTokenPurpose): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  const d = await db();
  await d.transaction(async (tx) => {
    await tx
      .update(emailTokens)
      .set({ usedAt: new Date() })
      .where(and(eq(emailTokens.userId, userId), eq(emailTokens.purpose, purpose), isNull(emailTokens.usedAt)));
    await tx.insert(emailTokens).values({
      userId,
      purpose,
      tokenHash: hash(token),
      expiresAt: new Date(Date.now() + TOKEN_MINUTES[purpose] * 60_000),
    });
  });
  return token;
}

/** Uses a token up and returns whose it was, or null if it's wrong, used or expired. One atomic update. */
export async function consumeEmailToken(token: string, purpose: EmailTokenPurpose): Promise<string | null> {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null;
  const d = await db();
  const [row] = await d
    .update(emailTokens)
    .set({ usedAt: new Date() })
    .where(and(eq(emailTokens.tokenHash, hash(token)), eq(emailTokens.purpose, purpose), isNull(emailTokens.usedAt), gt(emailTokens.expiresAt, new Date())))
    .returning({ userId: emailTokens.userId });
  return row?.userId ?? null;
}
