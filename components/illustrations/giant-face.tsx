/*
 * Decorative brand art made from the logo face (replaces the zellige patterns).
 * Tone-on-tone on the indigo frame; only the cursor eye is in full colour.
 * Reference: brand/illustrations/face-playground.html.
 */

const TILE =
  "M128 16C224.32 16 240 31.68 240 128C240 224.32 224.32 240 128 240C31.68 240 16 224.32 16 128C16 31.68 31.68 16 128 16Z";

/** A huge face bleeding off the bottom-right corner of the sign-in panel. */
export function GiantFace({ className = "" }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 256 256"
      className={`pointer-events-none absolute -right-[210px] -bottom-[250px] size-[720px] ${className}`}
    >
      <path d={TILE} fill="rgb(255 255 255 / 0.07)" stroke="rgb(255 255 255 / 0.14)" strokeWidth={1.2} />
      <rect className="face-slowblink" x={82} y={70} width={24} height={48} rx={12} fill="rgb(255 255 255 / 0.12)" />
      <rect className="face-slowblink" x={150} y={70} width={24} height={48} rx={12} fill="#FFD23F" style={{ filter: "drop-shadow(0 0 18px rgb(255 210 63 / 0.55))" }} />
      <path d="M170.4 150.5A50 50 0 0 1 85.6 150.5" fill="none" stroke="rgb(255 255 255 / 0.12)" strokeWidth={17} strokeLinecap="round" />
    </svg>
  );
}
