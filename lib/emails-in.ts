// Finding emails in a CSV or a pasted list (P5.3, P7.10). Pure: the waitlist
// import uses it on the server, and its dialog in the browser to count first.

export const EMAIL = /^[^\s@,;"']+@[^\s@,;"']+\.[^\s@,;"']+$/;

/** The emails in a CSV or plain list: any cell that looks like an email, lowercased, once each. */
export function emailsIn(text: string): string[] {
  const found = new Set<string>();
  for (const cell of text.split(/[\r\n,;\t]+/)) {
    const v = cell.trim().replace(/^"|"$/g, "").trim().toLowerCase();
    if (EMAIL.test(v)) found.add(v);
  }
  return [...found];
}

