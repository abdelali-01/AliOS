"use client";

import { useState } from "react";
import { emailsIn } from "@/lib/emails-in";
import { t } from "@/lib/i18n";

// The waitlist import's file picker (P7.10): says how many emails the file
// holds before anything is imported, with the same rule the server uses.
export function CsvField() {
  const [found, setFound] = useState<number | null>(null);
  return (
    <div className="space-y-1.5">
      <label className="label" htmlFor="waitlist-file">
        {t("admin.waitlistImport.file")}
      </label>
      <input
        id="waitlist-file"
        name="file"
        type="file"
        required
        accept=".csv,.txt,text/csv,text/plain"
        className="input"
        aria-describedby="waitlist-found"
        onChange={async (e) => {
          const file = e.currentTarget.files?.[0];
          setFound(file ? emailsIn(await file.text()).length : null);
        }}
      />
      <p id="waitlist-found" aria-live="polite" className={`text-[12.5px] ${found === 0 ? "text-late" : "text-muted"}`}>
        {found === null ? t("admin.waitlistImport.hint") : found === 0 ? t("admin.waitlistImport.foundNone") : t("admin.waitlistImport.found", { n: found })}
      </p>
    </div>
  );
}
