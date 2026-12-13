"use client";

import { useRef, useState, useTransition } from "react";
import { ImagePlus, Trash2 } from "lucide-react";
import { removeLogo, saveLogo } from "@/app/actions/settings";
import { LOGO_MAX_LENGTH } from "@/lib/blocks";
import { t } from "@/lib/i18n";
import { useToast } from "./ui/toaster";

/** Choose, replace or remove the workspace's logo (P4.1). Saves straight away. */
export function LogoField({ logo, name, canEdit }: { logo: string | null; name: string; canEdit: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [current, setCurrent] = useState(logo);
  const [pending, start] = useTransition();
  const toast = useToast();

  const choose = (file: File | undefined) => {
    if (!file) return;
    if (!/^image\/(png|jpeg)$/.test(file.type) || file.size > (LOGO_MAX_LENGTH * 3) / 4) {
      toast({ title: t("branding.logoBad"), tone: "error" });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result);
      start(async () => {
        const res = await saveLogo(dataUrl);
        if (res?.error) toast({ title: res.error, tone: "error" });
        else {
          setCurrent(dataUrl);
          toast({ title: t("branding.logoSaved") });
        }
      });
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="flex flex-wrap items-center gap-4">
      <div className="flex size-20 items-center justify-center overflow-hidden rounded-xl border border-line bg-white">
        {current ? (
          // eslint-disable-next-line @next/next/no-img-element -- a data URL from settings
          <img src={current} alt={t("branding.logoAlt", { name })} className="max-h-full max-w-full object-contain" />
        ) : (
          <ImagePlus size={22} aria-hidden className="text-faint" />
        )}
      </div>
      {canEdit && (
        <div className="flex flex-wrap gap-2">
          <input ref={input} type="file" accept="image/png,image/jpeg" className="sr-only" aria-label={t("branding.logoChoose")} onChange={(e) => choose(e.currentTarget.files?.[0])} />
          <button type="button" className="btn" disabled={pending} onClick={() => input.current?.click()}>
            <ImagePlus size={15} aria-hidden /> {current ? t("branding.logoReplace") : t("branding.logoChoose")}
          </button>
          {current && (
            <button
              type="button"
              className="btn btn-ghost"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  await removeLogo();
                  setCurrent(null);
                })
              }
            >
              <Trash2 size={15} aria-hidden /> {t("branding.logoRemove")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
