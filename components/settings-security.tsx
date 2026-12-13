"use client";

import { formatDay, todayISO } from "@/lib/dates";
import { useState } from "react";
import { Check, Fingerprint, Pencil, Plus, Trash2, X } from "lucide-react";
import { startRegistration } from "@simplewebauthn/browser";
import { addPasskey, passkeyRegistrationOptions, removePasskey, renamePasskey } from "@/app/actions/passkeys";
import { passkeyError, usePasskeySupport } from "./passkey";
import { ConfirmDialog } from "./ui/confirm-dialog";
import { useToast } from "./ui/toaster";

export type PasskeyView = { id: string; name: string; createdAt: string; lastUsedAt: string | null; backedUp: boolean };

/** Your passkeys, with add, rename and remove. Changes need "confirm it's you" (the surrounding fieldset). */
export function PasskeyList({ passkeys }: { passkeys: PasskeyView[] }) {
  const supported = usePasskeySupport();
  const [pending, setPending] = useState(false);
  const toast = useToast();

  const add = async () => {
    setPending(true);
    try {
      const result = await passkeyRegistrationOptions();
      if ("error" in result && result.error) {
        toast({ title: result.error, tone: "error" });
        return;
      }
      const response = await startRegistration({ optionsJSON: result.options });
      const saved = await addPasskey(response);
      if (saved.error) toast({ title: saved.error, tone: "error" });
      else toast({ title: "Passkey added. Next time, sign in with it." });
    } catch (err) {
      const name = err instanceof Error ? err.name : "";
      // InvalidStateError: this device already has a passkey for AliOS.
      const message = name === "InvalidStateError" ? "This device already has an AliOS passkey." : passkeyError(err);
      if (message) toast({ title: message, tone: "error" });
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="space-y-3">
      {passkeys.length > 0 ? (
        <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
          {passkeys.map((p) => (
            <PasskeyRow key={p.id} passkey={p} />
          ))}
        </ul>
      ) : (
        <p className="rounded-xl border border-dashed border-line-strong p-4 text-[13.5px] text-muted">
          No passkeys yet. A passkey uses your fingerprint, face or device PIN instead of a password and code, and can&apos;t be phished.
        </p>
      )}
      {supported ? (
        <button type="button" onClick={add} disabled={pending} className="btn">
          <Plus size={15} aria-hidden /> {pending ? "Waiting for your device…" : "Add a passkey"}
        </button>
      ) : (
        <p className="hint">This browser can&apos;t create passkeys.</p>
      )}
    </div>
  );
}

function PasskeyRow({ passkey }: { passkey: PasskeyView }) {
  const [editing, setEditing] = useState(false);
  const date = (iso: string) => formatDay(todayISO(new Date(iso)));

  return (
    <li className="flex flex-wrap items-center gap-3 px-4 py-3">
      <Fingerprint size={18} aria-hidden className="shrink-0 text-muted" />
      {editing ? (
        <form
          action={async (data) => {
            await renamePasskey(data);
            setEditing(false);
          }}
          className="flex min-w-0 flex-1 items-center gap-2"
        >
          <input type="hidden" name="id" value={passkey.id} />
          <label htmlFor={`pk-${passkey.id}`} className="sr-only">Passkey name</label>
          <input id={`pk-${passkey.id}`} name="name" defaultValue={passkey.name} maxLength={60} required autoFocus className="input min-w-0 flex-1" />
          <button className="btn btn-sm" aria-label="Save name"><Check size={14} aria-hidden /></button>
          <button type="button" onClick={() => setEditing(false)} className="btn btn-ghost btn-sm" aria-label="Cancel renaming"><X size={14} aria-hidden /></button>
        </form>
      ) : (
        <>
          <p className="min-w-0 flex-1">
            <span className="block truncate font-medium">{passkey.name}</span>
            <span className="block text-[12.5px] text-muted">
              Added {date(passkey.createdAt)} · {passkey.lastUsedAt ? `last used ${date(passkey.lastUsedAt)}` : "not used yet"}
              {passkey.backedUp && " · synced"}
            </span>
          </p>
          <button type="button" onClick={() => setEditing(true)} className="btn btn-ghost btn-sm" aria-label={`Rename ${passkey.name}`}>
            <Pencil size={14} aria-hidden />
          </button>
          <ConfirmDialog
            trigger={<><Trash2 size={14} aria-hidden /><span className="sr-only">Remove {passkey.name}</span></>}
            triggerClassName="btn btn-ghost btn-sm"
            title="Remove this passkey?"
            confirmLabel="Remove passkey"
            action={removePasskey}
            fields={{ id: passkey.id }}
          >
            “{passkey.name}” will stop signing you in. You can still use your password and code.
          </ConfirmDialog>
        </>
      )}
    </li>
  );
}
