import type { ReactNode } from "react";

const R = 46;
const C = 2 * Math.PI * R;

/**
 * The big ring. It drains as the block runs, with a soft glow and a dot at its
 * leading edge, and turns green when the block is done. With no planned length
 * (a free timer) it stays full. Dimmed while paused.
 *
 * Its size (--ring, also there for the text inside) comes from the stage's height
 * (100cqh, focus mode's <main> is a size container), so it shrinks on short screens
 * and the controls below always stay in view.
 */
export function ProgressRing({
  share,
  done,
  paused,
  label,
  children,
}: {
  share: number | null;
  done: boolean;
  paused: boolean;
  label: string;
  children: ReactNode;
}) {
  const left = share === null ? 1 : Math.max(1 - share, 0);
  // Leading dot: where the remaining arc ends, clockwise from the top.
  const angle = -Math.PI / 2 + left * 2 * Math.PI;
  const dot = { x: 50 + R * Math.cos(angle), y: 50 + R * Math.sin(angle) };
  const stroke = done ? "#4ade80" : "#ffffff";

  return (
    <div
      role="timer"
      aria-label={label}
      className={`relative grid size-(--ring) place-items-center [--ring:clamp(120px,min(46vmin,calc(100cqh_-_12rem),calc(100cqw_-_2rem)),400px)] max-sm:[--ring:clamp(120px,min(72vmin,calc(100cqh_-_11rem)),300px)] transition-opacity duration-700 ${paused ? "opacity-60" : ""} ${done ? "focus-done" : ""}`}
    >
      <svg viewBox="0 0 100 100" aria-hidden className="absolute inset-0 size-full overflow-visible">
        <circle cx="50" cy="50" r={R} fill="none" strokeWidth="1.6" stroke="white" strokeOpacity="0.1" />
        <g style={{ filter: `drop-shadow(0 0 3px ${stroke}99) drop-shadow(0 0 10px ${stroke}55)` }}>
          <circle
            cx="50"
            cy="50"
            r={R}
            fill="none"
            stroke={stroke}
            strokeOpacity="0.95"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeDasharray={C}
            strokeDashoffset={C * (1 - left)}
            transform="rotate(-90 50 50)"
            className="transition-[stroke-dashoffset,stroke] duration-1000 ease-linear motion-reduce:transition-none"
          />
          {left > 0.002 && left < 0.998 && (
            <circle cx={dot.x} cy={dot.y} r="1.9" fill={stroke} className="transition-[cx,cy] duration-1000 ease-linear motion-reduce:transition-none" />
          )}
        </g>
      </svg>
      <div className="relative text-center">{children}</div>
    </div>
  );
}
