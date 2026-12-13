"use client";

import { useEffect, useRef, useState } from "react";
import type { Settings } from "@/lib/db/schema";
import { LegalFooter, Letterhead } from "./letterhead";

type Profile = Omit<Settings, "workspaceId" | "updatedAt">;

/** Watches the surrounding form and redraws the real letterhead as you type. */
export function LetterheadPreview({ initial, fallbackName, fallbackEmail }: { initial: Profile; fallbackName: string; fallbackEmail: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [profile, setProfile] = useState(initial);

  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    const read = () => {
      const data = Object.fromEntries(new FormData(form)) as Record<string, string>;
      setProfile((p) => {
        const next = { ...p };
        for (const key of Object.keys(p) as (keyof Profile)[]) {
          if (typeof data[key] === "string") (next as Record<string, unknown>)[key] = data[key] || null;
        }
        next.brandColor = data.brandColor || p.brandColor;
        return next;
      });
    };
    form.addEventListener("input", read);
    form.addEventListener("form-values", read);
    return () => {
      form.removeEventListener("input", read);
      form.removeEventListener("form-values", read);
    };
  }, []);

  return (
    <div ref={ref} aria-label="Preview of your document header and footer" role="img" className="overflow-hidden rounded-xl border border-line bg-tint p-3">
      <div className="paper origin-top-left rounded-lg px-6 pt-6 pb-4 text-[13px] shadow-[0_2px_8px_rgb(15_14_26/0.08)]">
        <Letterhead profile={profile} fallbackName={fallbackName} fallbackEmail={fallbackEmail} />
        <div aria-hidden className="space-y-2">
          <div className="h-2.5 w-2/3 rounded bg-sunken" />
          <div className="h-2.5 w-full rounded bg-sunken" />
          <div className="h-2.5 w-5/6 rounded bg-sunken" />
        </div>
        <LegalFooter profile={profile} />
      </div>
    </div>
  );
}

const PRESETS = [
  ["#4f46e5", "Indigo"],
  ["#1d4ed8", "Blue"],
  ["#0f766e", "Teal"],
  ["#b45309", "Amber"],
  ["#be123c", "Rose"],
  ["#0f0e1a", "Ink"],
] as const;

/** WCAG contrast of a #rrggbb color against white paper. */
function contrastOnWhite(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
}

/** Preset swatches (all readable on white paper) plus a custom color. */
export function BrandColorField({ defaultValue }: { defaultValue: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(defaultValue);

  useEffect(() => {
    const form = input.current?.form;
    if (!form) return;
    const sync = () => setValue(input.current?.value ?? defaultValue);
    form.addEventListener("form-values", sync);
    return () => form.removeEventListener("form-values", sync);
  }, [defaultValue]);

  const pick = (hex: string) => {
    if (!input.current) return;
    input.current.value = hex;
    setValue(hex);
    input.current.dispatchEvent(new Event("input", { bubbles: true }));
  };

  return (
    <div>
      <span id="brand-l" className="label">Brand color</span>
      <div role="radiogroup" aria-labelledby="brand-l" className="flex flex-wrap items-center gap-2">
        {PRESETS.map(([hex, name]) => (
          <button
            key={hex}
            type="button"
            role="radio"
            aria-checked={value.toLowerCase() === hex}
            aria-label={name}
            title={name}
            onClick={() => pick(hex)}
            className="size-9 cursor-pointer rounded-full border border-white/25 ring-offset-2 ring-offset-paper aria-checked:ring-2 aria-checked:ring-ink"
            style={{ background: hex }}
          />
        ))}
        <label className="ml-1 flex cursor-pointer items-center gap-2 rounded-lg border border-line-strong px-2 py-1 text-[13px]">
          <input
            ref={input}
            name="brandColor"
            type="color"
            defaultValue={defaultValue}
            onInput={(e) => setValue(e.currentTarget.value)}
            className="size-7 cursor-pointer rounded border-0 bg-transparent p-0"
          />
          Custom
        </label>
      </div>
      {/^#[0-9a-f]{6}$/i.test(value) && contrastOnWhite(value) < 4.5 ? (
        <p role="status" className="mt-1 text-[12.5px] font-medium text-due">
          Too light to read on white paper. Pick a darker shade so your name stays legible.
        </p>
      ) : (
        <p className="hint">Used for your name and the line under the letterhead.</p>
      )}
    </div>
  );
}
