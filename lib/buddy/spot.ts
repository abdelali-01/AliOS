// Keep a buddy of `size` px fully inside the viewport, 8 px from the edges.
export function clampSpot(p: { x: number; y: number }, size: number, vw: number, vh: number) {
  const m = 8;
  return { x: Math.min(Math.max(p.x, m), vw - size - m), y: Math.min(Math.max(p.y, m), vh - size - m) };
}
