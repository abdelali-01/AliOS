"use client";

import Link from "next/link";
import { useState } from "react";
import { Trash2 } from "lucide-react";
import { deleteCurrentWorkspace } from "@/app/actions/workspaces";
import { ActionForm, SubmitButton } from "./action-form";
import { Modal } from "./ui/modal";
import { t } from "@/lib/i18n";

/**
 * Deleting a team workspace (its owner): what happens, the export first, then
 * its name typed to confirm. Restorable for 30 days from Settings → Workspaces.
 */
export function DeleteWorkspace({ name, members }: { name: string; members: number }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const matches = typed.trim().toLowerCase() === name.trim().toLowerCase();
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="btn btn-danger">
        <Trash2 size={15} aria-hidden /> {t("lifecycle.delete.button")}
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={t("lifecycle.delete.title", { name })}>
        <ul className="list-disc space-y-1.5 pl-5 text-[14px]">
          <li>{members > 1 ? t("lifecycle.delete.members", { n: members }) : t("lifecycle.delete.onlyYou")}</li>
          <li>{t("lifecycle.delete.billing")}</li>
          <li>{t("lifecycle.delete.restore")}</li>
        </ul>
        <p className="mt-3 text-[13.5px] text-muted">
          {t("lifecycle.delete.exportFirst")}{" "}
          <Link href="/settings/data" className="link">
            {t("lifecycle.delete.export")}
          </Link>
        </p>
        <ActionForm action={deleteCurrentWorkspace} className="mt-5 space-y-3">
          <label htmlFor="confirm-name" className="label">
            {t("lifecycle.delete.typeName", { name })}
          </label>
          <input id="confirm-name" name="confirm" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} className="input" />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setOpen(false)} className="btn btn-ghost">
              {t("billing.confirm.cancel")}
            </button>
            {matches ? (
              <SubmitButton className="btn btn-solid-danger" pendingText={t("lifecycle.delete.deleting")}>
                {t("lifecycle.delete.confirm")}
              </SubmitButton>
            ) : (
              <button type="button" disabled className="btn btn-solid-danger opacity-50">
                {t("lifecycle.delete.confirm")}
              </button>
            )}
          </div>
        </ActionForm>
      </Modal>
    </>
  );
}
