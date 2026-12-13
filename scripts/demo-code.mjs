// Prints the demo account's current two-factor code, so you can sign in to the
// demo without adding its key to an authenticator app.
//
//   npm run demo:code
//
// Reads the key from .data/demo-account.txt, written by `npm run demo:seed`.
// Demo only: a real account's key never leaves the database.
import { createHmac } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";

const file = ".data/demo-account.txt";
if (!existsSync(file)) {
  console.error("No demo yet. Run `npm run demo:seed` first.");
  process.exit(1);
}
const secret = readFileSync(file, "utf8").match(/2FA key:\s*([A-Z2-7]+)/)?.[1];
if (!secret) {
  console.error(`No 2FA key in ${file}.`);
  process.exit(1);
}

// RFC 6238 TOTP: base32 key, SHA-1, 30-second steps, 6 digits.
const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const bits = [...secret].map((c) => alphabet.indexOf(c).toString(2).padStart(5, "0")).join("");
const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
const step = Math.floor(Date.now() / 30_000);
const counter = Buffer.alloc(8);
counter.writeBigUInt64BE(BigInt(step));
const hmac = createHmac("sha1", key).update(counter).digest();
const offset = hmac[hmac.length - 1] & 15;
const code = String((hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
const left = 30 - (Math.floor(Date.now() / 1000) % 30);

console.log(`${code}   (valid for ${left} more seconds)`);
