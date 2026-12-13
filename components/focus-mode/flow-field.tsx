"use client";

import { useEffect, useRef } from "react";

/** Reads a CSS colour (e.g. "var(--type-3)") as an RGB triple. */
function rgb(css: string): [number, number, number] {
  const probe = document.createElement("span");
  probe.style.color = css;
  probe.style.display = "none";
  document.body.appendChild(probe);
  const value = getComputedStyle(probe).color;
  probe.remove();
  const m = value.match(/\d+(\.\d+)?/g)?.map(Number) ?? [99, 102, 241];
  return [m[0], m[1], m[2]];
}

/** Rotates a colour's hue a little, for the companion blobs. */
function shift([r, g, b]: [number, number, number], k: number): [number, number, number] {
  return [Math.min(255, r * (1 - k) + b * k), Math.min(255, g * (1 - k / 2) + r * (k / 2)), Math.min(255, b * (1 - k) + g * k)];
}

const FPS = 30;

/**
 * Slow, living colour behind the timer: a few large soft lights drifting on
 * Lissajous paths, blended and blurred. Drawn at half size on a canvas and
 * scaled up. Calms almost to a stop when paused; one still frame with reduced motion.
 */
export function FlowField({ color, paused = false }: { color: string; paused?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const speed = useRef(1);

  useEffect(() => {
    speed.current = paused ? 0.08 : 1;
  }, [paused]);

  useEffect(() => {
    const canvas = ref.current;
    const g = canvas?.getContext("2d");
    if (!canvas || !g) return;

    const base = rgb(color);
    const primary = rgb("var(--primary)");
    const lights = [
      { c: base, r: 0.55, fx: 0.031, fy: 0.023, px: 0, py: 1.3 },
      { c: primary, r: 0.5, fx: 0.019, fy: 0.027, px: 2.1, py: 0.2 },
      { c: shift(base, 0.35), r: 0.45, fx: 0.025, fy: 0.017, px: 4.2, py: 2.8 },
      { c: shift(primary, 0.5), r: 0.4, fx: 0.014, fy: 0.033, px: 1.1, py: 4.4 },
      { c: base, r: 0.3, fx: 0.041, fy: 0.029, px: 3.3, py: 5.6 },
    ];

    const resize = () => {
      canvas.width = Math.max(Math.round(window.innerWidth / 2), 1);
      canvas.height = Math.max(Math.round(window.innerHeight / 2), 1);
    };
    resize();
    window.addEventListener("resize", resize);

    let t = Math.random() * 100;
    const draw = () => {
      const { width: w, height: h } = canvas;
      const size = Math.max(w, h);
      g.globalCompositeOperation = "source-over";
      g.fillStyle = "#0b0a16";
      g.fillRect(0, 0, w, h);
      g.globalCompositeOperation = "lighter";
      for (const l of lights) {
        const x = w * (0.5 + 0.38 * Math.sin(t * l.fx + l.px));
        const y = h * (0.5 + 0.34 * Math.cos(t * l.fy + l.py));
        const radius = size * l.r * (0.9 + 0.1 * Math.sin(t * 0.05 + l.px));
        const grad = g.createRadialGradient(x, y, 0, x, y, radius);
        const [r, gg, b] = l.c;
        grad.addColorStop(0, `rgba(${r},${gg},${b},0.55)`);
        grad.addColorStop(0.5, `rgba(${r},${gg},${b},0.18)`);
        grad.addColorStop(1, `rgba(${r},${gg},${b},0)`);
        g.fillStyle = grad;
        g.fillRect(0, 0, w, h);
      }
    };

    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    draw();
    if (still) {
      return () => window.removeEventListener("resize", resize);
    }

    let raf = 0;
    let last = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (document.hidden || now - last < 1000 / FPS) return;
      const dt = last ? (now - last) / 1000 : 0;
      last = now;
      t += dt * speed.current * 2;
      draw();
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, [color]);

  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <canvas
        ref={ref}
        className={`absolute inset-0 size-full scale-110 blur-[60px] transition-[filter] duration-1000 ${paused ? "saturate-[0.35]" : "saturate-[1.25]"}`}
      />
      {/* Keeps text readable over the light. */}
      <div className="absolute inset-0 bg-[#0b0a16]/35" />
    </div>
  );
}
