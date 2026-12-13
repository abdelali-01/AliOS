"use client";

import { useState } from "react";
import { Printer } from "lucide-react";
import { saveDocument } from "@/app/actions/documents";
import { useToast } from "./ui/toaster";

/**
 * Saves the editor form, then opens the printable page, so the PDF always
 * matches what's on screen. Saving with no changes doesn't add a version.
 */
export function OpenPdfButton({ formId, href }: { formId: string; href: string }) {
  const [pending, setPending] = useState(false);
  const toast = useToast();

  async function open() {
    const form = document.getElementById(formId);
    if (!(form instanceof HTMLFormElement)) return;
    // Open the tab inside the click, before awaiting, so it isn't blocked as a popup.
    const tab = window.open("", "_blank");
    setPending(true);
    try {
      const result = await saveDocument(undefined, new FormData(form));
      if (result?.error) {
        tab?.close();
        toast({ title: result.error, tone: "error" });
        return;
      }
      if (tab) tab.location.href = href;
      else window.open(href, "_blank");
    } catch {
      tab?.close();
      toast({ title: "Couldn't save the document. Try again.", tone: "error" });
    } finally {
      setPending(false);
    }
  }

  return (
    <button type="button" onClick={open} disabled={pending} className="btn btn-primary w-full">
      <Printer size={15} aria-hidden /> {pending ? "Saving…" : "Open as PDF"}
    </button>
  );
}
