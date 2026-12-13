// Fields the buddy must never look at.
const NAMES = /password|passcode|secret|iban|card|cvc|cvv|token|pin\b|otp/i;

export function isSensitiveField(f: { type?: string; id?: string; name?: string; autocomplete?: string; sensitive?: boolean; inSensitiveZone?: boolean }): boolean {
  if (f.sensitive || f.inSensitiveZone) return true;
  if (f.type === "password") return true;
  if (f.autocomplete && /password|cc-|one-time-code/i.test(f.autocomplete)) return true;
  return NAMES.test(`${f.id ?? ""} ${f.name ?? ""}`);
}
