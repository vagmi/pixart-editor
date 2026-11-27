// Rig overlay: draw bones over the canvas + joint hit-testing. Pure math and
// immediate-mode canvas calls only — no React, unit-tested without a browser.
import type { BoneDef, BonePlacement } from "@pixart/rig";

const JOINT_R = 3;
const LINE = "#ffd479";
const SELECTED = "#7df9ff";

/** Nearest joint (tip preferred) within tol pixels, else null. */
export function hitBoneJoint(
  fk: Record<string, BonePlacement>,
  order: string[],
  x: number,
  y: number,
  tol: number,
): string | null {
  let best: string | null = null;
  let bestD = tol;
  for (const id of order) {
    const p = fk[id];
    if (!p) continue;
    const d = Math.hypot(p.tip.x - x, p.tip.y - y);
    if (d <= bestD) {
      bestD = d;
      best = id;
    }
  }
  // Bases only win strictly: a child base coincides with its parent tip,
  // and the tip (the draggable end) must keep the tie.
  for (const id of order) {
    const p = fk[id];
    if (!p) continue;
    const d = Math.hypot(p.base.x - x, p.base.y - y);
    if (d < bestD) {
      bestD = d;
      best = id;
    }
  }
  return best;
}

/** Draw order = bones array order (parents before children). */
export function drawRigOverlay(
  ctx: CanvasRenderingContext2D,
  bones: BoneDef[],
  fk: Record<string, BonePlacement>,
  selected: string | null,
  zoom: number,
): void {
  ctx.save();
  ctx.lineWidth = Math.max(1, zoom / 8);
  for (const b of bones) {
    const p = fk[b.id];
    if (!p) continue;
    const active = b.id === selected;
    ctx.strokeStyle = active ? SELECTED : LINE;
    ctx.beginPath();
    ctx.moveTo(p.base.x * zoom, p.base.y * zoom);
    ctx.lineTo(p.tip.x * zoom, p.tip.y * zoom);
    ctx.stroke();
    for (const [px, py, tip] of [[p.base.x, p.base.y, false], [p.tip.x, p.tip.y, true]] as const) {
      ctx.fillStyle = active && tip ? SELECTED : LINE;
      ctx.beginPath();
      ctx.arc(px * zoom, py * zoom, JOINT_R * Math.max(1, zoom / 8), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}
