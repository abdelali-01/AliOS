import type { ReactNode } from "react";

/*
 * Empty-state scenes built only from the logo's parts: squircle tiles, pills,
 * the smile curve and one yellow cursor per drawing. Colours follow the theme.
 * Reference: brand/illustrations/demo.html. Rules: docs/ux-rules.md §19.
 */

export type SceneKind = "leads" | "invoices" | "tasks" | "search" | "meetings" | "documents" | "generic";

const TINT = "var(--tint)";
const PRIMARY = "var(--primary)";
const SOFT = "color-mix(in srgb, var(--primary) 45%, var(--tint))";
const PAPER = "var(--surface)";
const LINE = "var(--line-strong)";

const r = (v: number) => Math.round(v * 100) / 100;

/** The logo's squircle in a box. */
function Sq({ x, y, w, h = w, fill }: { x: number; y: number; w: number; h?: number; fill: string }) {
  const k = 0.86;
  const mx = x + w / 2, my = y + h / 2, cx = (w / 2) * k, cy = (h / 2) * k;
  const d =
    `M${r(mx)} ${y}C${r(mx + cx)} ${y} ${x + w} ${r(my - cy)} ${x + w} ${r(my)}` +
    `C${x + w} ${r(my + cy)} ${r(mx + cx)} ${y + h} ${r(mx)} ${y + h}` +
    `C${r(mx - cx)} ${y + h} ${x} ${r(my + cy)} ${x} ${r(my)}` +
    `C${x} ${r(my - cy)} ${r(mx - cx)} ${y} ${r(mx)} ${y}Z`;
  return <path d={d} fill={fill} />;
}

function Pill({ x, y, w, h, fill }: { x: number; y: number; w: number; h: number; fill: string }) {
  return <rect x={x} y={y} width={w} height={h} rx={Math.min(w, h) / 2} fill={fill} />;
}

/** The yellow cursor: the one bright thing in every drawing. */
function Cursor({ x, y, h = 14, w = 4 }: { x: number; y: number; h?: number; w?: number }) {
  return <rect className="face-blink-caret" x={x} y={y} width={w} height={h} rx={w / 2} fill="#FFD23F" />;
}

function Check({ x, y }: { x: number; y: number }) {
  return <path d={`M${x + 3} ${y + 6}l2.5 2.5 4.5-5`} fill="none" stroke={PAPER} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />;
}

const SCENES: Record<SceneKind, ReactNode> = {
  // Two lead cards, and the empty slot below with the cursor waiting for the next one.
  leads: (
    <>
      <Sq x={18} y={22} w={124} h={82} fill={TINT} />
      <Sq x={30} y={34} w={100} h={22} fill={PAPER} />
      <Pill x={40} y={41} w={8} h={8} fill={PRIMARY} />
      <Pill x={54} y={42} w={48} h={6} fill={LINE} />
      <Sq x={30} y={60} w={100} h={22} fill={PAPER} />
      <Pill x={40} y={67} w={8} h={8} fill={SOFT} />
      <Pill x={54} y={68} w={34} h={6} fill={LINE} />
      <path d="M48 92H118" stroke={LINE} strokeWidth={2} strokeDasharray="3 5" strokeLinecap="round" />
      <Cursor x={40} y={84} />
    </>
  ),
  // An invoice with the cursor on the total line.
  invoices: (
    <>
      <Sq x={44} y={8} w={72} h={104} fill={TINT} />
      <Sq x={52} y={16} w={56} h={88} fill={PAPER} />
      <Pill x={60} y={26} w={22} h={6} fill={PRIMARY} />
      <Pill x={60} y={40} w={40} h={4} fill={LINE} />
      <Pill x={60} y={48} w={32} h={4} fill={LINE} />
      <Pill x={60} y={56} w={36} h={4} fill={LINE} />
      <path d="M60 70H100" stroke={LINE} strokeWidth={2} strokeLinecap="round" />
      <Pill x={60} y={78} w={16} h={6} fill={SOFT} />
      <Pill x={84} y={78} w={14} h={6} fill={PRIMARY} />
      <Cursor x={101} y={75} h={12} />
    </>
  ),
  // Three ticked tasks with the smile underneath; the cursor waits on the last line.
  tasks: (
    <>
      <Sq x={30} y={14} w={100} h={92} fill={TINT} />
      {[0, 1, 2].map((i) => (
        <g key={i}>
          <Sq x={42} y={26 + i * 20} w={12} fill={PRIMARY} />
          <Check x={42} y={26 + i * 20} />
          <Pill x={60} y={29 + i * 20} w={48 - i * 10} h={6} fill={LINE} />
        </g>
      ))}
      <path d="M97.4 83.9A22 22 0 0 1 62.6 83.9" fill="none" stroke={PRIMARY} strokeWidth={4} strokeLinecap="round" />
      <Cursor x={92} y={66} h={10} w={3} />
    </>
  ),
  // A search bar with the cursor typing, and a squircle magnifier.
  search: (
    <>
      <Sq x={26} y={34} w={96} h={30} fill={TINT} />
      <Pill x={38} y={46} w={34} h={6} fill={LINE} />
      <Cursor x={76} y={42} />
      <Sq x={108} y={58} w={28} fill={PRIMARY} />
      <Sq x={114} y={64} w={16} fill={TINT} />
      <path d="M132 82L142 92" stroke={PRIMARY} strokeWidth={6} strokeLinecap="round" />
    </>
  ),
  // A week of squircle slots; the cursor holds one.
  meetings: (
    <>
      <Sq x={24} y={18} w={112} h={86} fill={TINT} />
      <Pill x={36} y={28} w={30} h={6} fill={PRIMARY} />
      {[0, 1, 2].flatMap((row) =>
        [0, 1, 2, 3, 4]
          .filter((col) => !(row === 1 && col === 2))
          .map((col) => <Sq key={`${row}-${col}`} x={36 + col * 18} y={44 + row * 18} w={14} fill={PAPER} />),
      )}
      <Sq x={72} y={62} w={14} fill={PRIMARY} />
      <Cursor x={77.5} y={64.5} h={9} w={3} />
    </>
  ),
  // A stack of sheets, the cursor ready to write.
  documents: (
    <>
      <Sq x={46} y={24} w={60} h={86} fill={TINT} />
      <Sq x={60} y={16} w={60} h={88} fill={PRIMARY} />
      <Pill x={70} y={30} w={24} h={6} fill={PAPER} />
      <Pill x={70} y={44} w={40} h={4} fill={SOFT} />
      <Pill x={70} y={52} w={32} h={4} fill={SOFT} />
      <Pill x={70} y={60} w={36} h={4} fill={SOFT} />
      <Cursor x={70} y={72} h={12} />
    </>
  ),
  // Anything else: a quiet tile, one line, the cursor.
  generic: (
    <>
      <Sq x={50} y={20} w={60} h={80} fill={TINT} />
      <Pill x={62} y={46} w={26} h={6} fill={LINE} />
      <Pill x={62} y={58} w={22} h={6} fill={LINE} />
      <Cursor x={89} y={55} h={12} />
    </>
  ),
};

export function Scene({ kind = "generic", className = "" }: { kind?: SceneKind; className?: string }) {
  return (
    <svg viewBox="0 0 160 120" width={160} height={120} aria-hidden="true" focusable="false" className={`shrink-0 ${className}`}>
      {SCENES[kind]}
    </svg>
  );
}
