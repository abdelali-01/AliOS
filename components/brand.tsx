/*
 * The AliOS face (public/logo has every version). This one sits on the brand
 * colour: the tile takes currentColor, the left eye and smile are cut out so
 * the background shows through, and the right eye is the yellow cursor.
 * Drawn with the small-size cut, which stays readable from 20 to 48 px.
 */
const FACE_TILE =
  "M128 16C224.32 16 240 31.68 240 128C240 224.32 224.32 240 128 240C31.68 240 16 224.32 16 128C16 31.68 31.68 16 128 16Z";
const FACE_CUTS =
  "M61 78A17 17 0 0 1 95 78V106A17 17 0 0 1 61 106ZM188.21 159.62A71 71 0 0 1 67.79 159.62A13 13 0 0 1 89.84 145.85A45 45 0 0 0 166.16 145.85A13 13 0 0 1 188.21 159.62Z";
const FACE_CURSOR = "M161 78A17 17 0 0 1 195 78V106A17 17 0 0 1 161 106Z";

export function AliosMark({ size = 30, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 256 256" aria-hidden className={`shrink-0 ${className}`}>
      <path fill="currentColor" fillRule="evenodd" d={FACE_TILE + FACE_CUTS} />
      <path fill="#FFD23F" d={FACE_CURSOR} />
    </svg>
  );
}

/** The logo with its name. The living face is the buddy (components/buddy), not this mark. */
export function BrandMark({ className = "", size = 30 }: { className?: string; size?: number }) {
  return (
    <span className={`inline-flex items-center gap-2.5 font-display text-[21px] font-bold tracking-[-0.02em] ${className}`}>
      <AliosMark size={size} />
      <span className="rail:hidden">AliOS</span>
    </span>
  );
}
