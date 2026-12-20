import type { Vec } from './geometry';

export interface EraserPoint extends Vec {
  t: number;
}

export const ERASER_TRAIL_MS = 240;

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function circlePath(cx: number, cy: number, r: number): string {
  const k = r.toFixed(2);
  return `M ${(cx - r).toFixed(2)} ${cy.toFixed(2)} a ${k} ${k} 0 1 0 ${(r * 2).toFixed(2)} 0 a ${k} ${k} 0 1 0 ${(-r * 2).toFixed(2)} 0 Z`;
}

/**
 * Builds an SVG path for a smooth tapering eraser ribbon like Excalidraw's eraser trail.
 */
export function buildEraserTrailPath(
  points: readonly EraserPoint[],
  now: number,
  maxAgeMs = ERASER_TRAIL_MS,
): string | null {
  const active = points.filter((p) => now - p.t < maxAgeMs);
  if (active.length === 0) return null;

  if (active.length === 1) {
    const p = active[0]!;
    const life = clamp(1 - (now - p.t) / maxAgeMs, 0, 1);
    const r = 5 * life;
    return r >= 0.4 ? circlePath(p.x, p.y, r) : null;
  }

  const left: Vec[] = [];
  const right: Vec[] = [];
  const n = active.length;

  for (let i = 0; i < n; i += 1) {
    const curr = active[i]!;
    const prev = active[Math.max(0, i - 1)]!;
    const next = active[Math.min(n - 1, i + 1)]!;
    let dx = next.x - prev.x;
    let dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    dx /= len;
    dy /= len;

    const nx = -dy;
    const ny = dx;
    const life = clamp(1 - (now - curr.t) / maxAgeMs, 0, 1);
    const progress = i / (n - 1);
    const radius = Math.max(0.2, 5.5 * life * (0.15 + 0.85 * progress));

    left.push({ x: curr.x + nx * radius, y: curr.y + ny * radius });
    right.push({ x: curr.x - nx * radius, y: curr.y - ny * radius });
  }

  const tip = active[n - 1]!;
  const tipLife = clamp(1 - (now - tip.t) / maxAgeMs, 0, 1);
  const tipRadius = Math.max(0.4, 5.5 * tipLife);

  const parts: string[] = [`M ${left[0]!.x.toFixed(2)} ${left[0]!.y.toFixed(2)}`];
  for (let i = 1; i < left.length; i += 1) {
    parts.push(`L ${left[i]!.x.toFixed(2)} ${left[i]!.y.toFixed(2)}`);
  }
  const endR = right[right.length - 1]!;
  parts.push(
    `A ${tipRadius.toFixed(2)} ${tipRadius.toFixed(2)} 0 0 1 ${endR.x.toFixed(2)} ${endR.y.toFixed(2)}`,
  );
  for (let i = right.length - 2; i >= 0; i -= 1) {
    parts.push(`L ${right[i]!.x.toFixed(2)} ${right[i]!.y.toFixed(2)}`);
  }
  parts.push('Z');
  return parts.join(' ');
}
