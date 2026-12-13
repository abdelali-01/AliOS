import { PLATFORMS } from "@/lib/content";

const SHORT: Record<string, string> = {
  Instagram: "IG",
  TikTok: "TT",
  "YouTube Shorts": "YT",
  LinkedIn: "IN",
  Facebook: "FB",
};

/** Small platform tags. Brand logos aren't used; the letters stay legible. */
export function PlatformTags({ platforms }: { platforms: string[] }) {
  if (!platforms.length) return null;
  const sorted = [...platforms].sort((a, b) => PLATFORMS.indexOf(a as never) - PLATFORMS.indexOf(b as never));
  return (
    <span className="inline-flex gap-1" aria-label={`Platforms: ${sorted.join(", ")}`}>
      {sorted.map((p) => (
        <span key={p} title={p} className="rounded bg-tint px-1 text-[10.5px] leading-4 font-bold tracking-wide text-primary">
          {SHORT[p] ?? p.slice(0, 2)}
        </span>
      ))}
    </span>
  );
}

export function PillarTag({ pillar }: { pillar: string | null }) {
  if (!pillar) return null;
  return <span className="truncate rounded-full border border-line px-2 text-[11.5px] leading-5 text-muted">{pillar}</span>;
}
