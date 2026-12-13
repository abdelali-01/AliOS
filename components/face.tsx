import type { FaceState } from "@/lib/face";

/*
 * The AliOS face in every expression. Server-safe: the state is a data
 * attribute and CSS (app/globals.css, "face") shows the right parts.
 * Geometry is the logo's 256 grid; brand/illustrations/face-playground.html is the reference.
 */

const TILE =
  "M128 16C224.32 16 240 31.68 240 128C240 224.32 224.32 240 128 240C31.68 240 16 224.32 16 128C16 31.68 31.68 16 128 16Z";

function Pill({ x, y, w, h, cls, part }: { x: number; y: number; w: number; h: number; cls: string; part: string }) {
  return <rect className={cls} data-part={part} x={x} y={y} width={w} height={h} rx={Math.min(w, h) / 2} />;
}

export function Face({
  state = "idle",
  size = 32,
  tone = "color",
  className = "",
}: {
  state?: FaceState;
  size?: number;
  /** "color": indigo tile for content areas. "brand": white tile on the indigo frame. */
  tone?: "color" | "brand";
  className?: string;
}) {
  // Small faces get bolder features, like the logo's small-size cut.
  const features = size <= 40 ? "translate(128 132) scale(1.2) translate(-128 -132)" : undefined;
  return (
    <svg
      className={`face ${className}`}
      data-state={state}
      data-tone={tone}
      width={size}
      height={size}
      viewBox="0 0 256 256"
      aria-hidden="true"
      focusable="false"
    >
      <path className="face-tile" d={TILE} />
      <g transform={features}>
        {/* idle / blink: the logo */}
        <g className="face-eye" data-part="idle">
          <Pill x={82} y={70} w={24} h={48} cls="face-feat" part="idle" />
        </g>
        <g className="face-eye" data-part="idle">
          <Pill x={150} y={70} w={24} h={48} cls="face-cursor" part="idle" />
        </g>
        <path className="face-stroke" data-part="idle" d="M170.4 150.5A50 50 0 0 1 85.6 150.5" />
        {/* happy / won: ^ ^ and a bigger smile */}
        <path className="face-stroke" data-part="happy" d="M80 104Q94 76 108 104" />
        <path className="face-stroke face-stroke-cursor" data-part="happy" d="M148 104Q162 76 176 104" />
        <path className="face-stroke" data-part="happy" d="M78.6 142A56 56 0 0 0 177.4 142" />
        {/* focus: narrowed eyes, a short calm mouth; the cursor eye pulses */}
        <Pill x={80} y={88} w={28} h={16} cls="face-feat" part="focus" />
        <Pill x={148} y={88} w={28} h={16} cls="face-cursor face-pulse" part="focus" />
        <path className="face-stroke" data-part="focus" d="M106 164H150" />
        {/* concerned: smaller eyes, a gentle wavy mouth */}
        <Pill x={84} y={84} w={20} h={34} cls="face-feat" part="concerned" />
        <Pill x={152} y={84} w={20} h={34} cls="face-cursor" part="concerned" />
        <path className="face-stroke" data-part="concerned" d="M100 170Q114 160 128 170T156 170" />
        {/* offline: dot eyes, the cursor goes out, flat mouth */}
        <circle className="face-feat" data-part="offline" cx={94} cy={98} r={13} />
        <circle className="face-feat" data-part="offline" cx={162} cy={98} r={13} />
        <path className="face-stroke" data-part="offline" d="M104 166H152" />
        {/* sleep: closed eyes, soft smile, two floating z */}
        <path className="face-stroke" data-part="sleep" d="M80 96Q94 112 108 96" />
        <path className="face-stroke" data-part="sleep" d="M148 96Q162 112 176 96" />
        <path className="face-stroke" data-part="sleep" d="M108 158Q128 172 148 158" />
        {/* peek (404): eyes looking up over the card */}
        <Pill x={96} y={58} w={28} h={50} cls="face-feat" part="peek" />
        <Pill x={160} y={58} w={28} h={50} cls="face-cursor" part="peek" />
      </g>
      <g className="face-z" data-part="sleep">
        <path className="face-zz" d="M206 34h22l-22 24h22" />
        <path className="face-zz face-zz-2" d="M232 8h14l-14 16h14" />
      </g>
    </svg>
  );
}

/** The won-stage marker on the pipeline rail: the logo face, drawn for 14–16 px. */
export function MiniFace({ size = 16, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 256 256" aria-hidden="true" focusable="false" className={`shrink-0 ${className}`}>
      <path d={TILE} fill="var(--primary)" />
      <rect x={61} y={62} width={34} height={60} rx={17} fill="#fff" />
      <rect x={161} y={62} width={34} height={60} rx={17} fill="#FFD23F" />
      <path d="M192 146A72 72 0 0 1 64 146" fill="none" stroke="#fff" strokeWidth={28} strokeLinecap="round" />
    </svg>
  );
}
