"use client";

import { useState } from "react";
import { Pencil } from "lucide-react";
import { updateClient } from "@/app/actions/clients";
import type { Client } from "@/lib/db/schema";
import { ActionForm, SubmitButton } from "../action-form";
import { Modal } from "../ui/modal";

/** Edit a client's name, contact and legal details. Every deal of it shows the change. */
export function EditClientButton({ client }: { client: Client }) {
  const [open, setOpen] = useState(false);
  const v = (k: keyof Client) => (client[k] as string | null) ?? "";
  return (
    <>
      <button type="button" className="btn" onClick={() => setOpen(true)}>
        <Pencil size={15} aria-hidden /> Edit
      </button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        size="lg"
        title="Edit client"
        description="These details are shared by all of this client's leads and projects, and printed on their documents and invoices."
      >
        <ActionForm action={updateClient} successText="Client saved" onSuccess={() => setOpen(false)} className="space-y-5">
          <input type="hidden" name="id" value={client.id} />
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="cl-name" className="label">Name <span className="font-normal text-faint">(company, or the person)</span></label>
              <input id="cl-name" name="name" required maxLength={160} defaultValue={client.name} className="input" autoFocus />
            </div>
            <div>
              <label htmlFor="cl-contact" className="label">Contact person</label>
              <input id="cl-contact" name="contactName" defaultValue={v("contactName")} className="input" />
            </div>
            <div>
              <label htmlFor="cl-language" className="label">Documents in</label>
              <select id="cl-language" name="language" defaultValue={client.language} className="input">
                <option value="fr">French</option>
                <option value="en">English</option>
              </select>
            </div>
            <div>
              <label htmlFor="cl-email" className="label">Email</label>
              <input id="cl-email" name="email" type="email" defaultValue={v("email")} className="input" />
            </div>
            <div>
              <label htmlFor="cl-phone" className="label">Phone</label>
              <input id="cl-phone" name="phone" defaultValue={v("phone")} className="input" />
            </div>
            <div>
              <label htmlFor="cl-whatsapp" className="label">WhatsApp</label>
              <input id="cl-whatsapp" name="whatsapp" defaultValue={v("whatsapp")} className="input" />
            </div>
            <div>
              <label htmlFor="cl-country" className="label">Country</label>
              <input id="cl-country" name="country" defaultValue={v("country")} className="input" />
            </div>
          </div>

          <fieldset className="grid gap-4 sm:grid-cols-2">
            <legend className="heading mb-3">Legal details</legend>
            <div className="sm:col-span-2">
              <label htmlFor="cl-address" className="label">Address</label>
              <textarea id="cl-address" name="address" rows={2} defaultValue={v("address")} className="input" />
            </div>
            <div>
              <label htmlFor="cl-nif" className="label">NIF</label>
              <input id="cl-nif" name="nif" defaultValue={v("nif")} className="input" />
            </div>
            <div>
              <label htmlFor="cl-nis" className="label">NIS</label>
              <input id="cl-nis" name="nis" defaultValue={v("nis")} className="input" />
            </div>
            <div>
              <label htmlFor="cl-rc" className="label">RC</label>
              <input id="cl-rc" name="rc" defaultValue={v("rc")} className="input" />
            </div>
            <div>
              <label htmlFor="cl-ai" className="label">AI</label>
              <input id="cl-ai" name="ai" defaultValue={v("ai")} className="input" />
            </div>
          </fieldset>

          <div>
            <label htmlFor="cl-notes" className="label">Notes <span className="font-normal text-faint">(optional)</span></label>
            <textarea id="cl-notes" name="notes" rows={3} defaultValue={v("notes")} className="input" placeholder="How they like to work, who decides, payment habits…" />
          </div>

          <div className="flex justify-end gap-2 border-t border-line pt-4">
            <button type="button" className="btn" onClick={() => setOpen(false)}>Cancel</button>
            <SubmitButton pendingText="Saving…">Save client</SubmitButton>
          </div>
        </ActionForm>
      </Modal>
    </>
  );
}
