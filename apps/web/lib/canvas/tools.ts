/** Pure helpers for the frame, lasso, bucket-fill and web-embed tools. */
import type { CanvasShape } from '@collabdocs/crdt';
import { boxBounds, boxCorners, localPoints, rotatePoint, boxCenter, type Vec } from './geometry';

/* Frames ---------------------------------------------------------------------------------------- */

/** Adds everything lying fully inside any selected frame. Returns ids in stacking order. */
export function withFrameChildren(
  ids: readonly string[],
  shapes: readonly CanvasShape[],
): string[] {
  const picked = new Set(ids);
  for (const frame of shapes) {
    if (frame.kind !== 'frame' || !picked.has(frame.id)) continue;
    const f = boxBounds(frame);
    for (const s of shapes) {
      if (s.locked) continue;
      const b = boxBounds(s);
      if (
        b.x >= f.x &&
        b.y >= f.y &&
        b.x + b.width <= f.x + f.width &&
        b.y + b.height <= f.y + f.height
      )
        picked.add(s.id);
    }
  }
  return shapes.filter((s) => picked.has(s.id)).map((s) => s.id);
}

/* Lasso and bucket ------------------------------------------------------------------------------ */

export function pointInPolygon(p: Vec, poly: readonly Vec[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x)
      inside = !inside;
  }
  return inside;
}

/** World-space points that trace a shape's visible outline. */
function outline(s: CanvasShape): Vec[] {
  const c = boxCenter(s);
  const turn = (p: Vec) => rotatePoint({ x: s.x + p.x, y: s.y + p.y }, c, s.rotation);
  const { width: w, height: h } = s;
  if (s.kind === 'line' || s.kind === 'arrow' || s.kind === 'draw') {
    const pts = localPoints(s);
    if (pts.length > 0) return pts.map(turn);
  }
  if (s.kind === 'ellipse') {
    return Array.from({ length: 16 }, (_, i) => {
      const t = (i / 16) * Math.PI * 2;
      return turn({ x: w / 2 + (w / 2) * Math.cos(t), y: h / 2 + (h / 2) * Math.sin(t) });
    });
  }
  if (s.kind === 'diamond') {
    return [
      { x: w / 2, y: 0 },
      { x: w, y: h / 2 },
      { x: w / 2, y: h },
      { x: 0, y: h / 2 },
    ].map(turn);
  }
  return boxCorners(s);
}

/** Ids of unlocked shapes completely enclosed by the lasso loop. */
export function lassoHits(shapes: readonly CanvasShape[], loop: readonly Vec[]): string[] {
  if (loop.length < 3) return [];
  return shapes
    .filter((s) => !s.locked && outline(s).every((p) => pointInPolygon(p, loop)))
    .map((s) => s.id);
}

/** A line or stroke whose ends (nearly) meet, so it has an inside that can be filled. */
export function isClosedPath(s: Pick<CanvasShape, 'points' | 'width' | 'height'>): boolean {
  const pts = localPoints(s);
  if (pts.length < 4) return false;
  const gap = Math.hypot(pts[0]!.x - pts.at(-1)!.x, pts[0]!.y - pts.at(-1)!.y);
  return gap <= Math.max(10, Math.hypot(s.width, s.height) * 0.12);
}

export function insideClosedPath(s: CanvasShape, world: Vec): boolean {
  if ((s.kind !== 'draw' && s.kind !== 'line') || !isClosedPath(s)) return false;
  const local = rotatePoint(world, boxCenter(s), -s.rotation);
  return pointInPolygon({ x: local.x - s.x, y: local.y - s.y }, localPoints(s));
}

/* Web embeds ------------------------------------------------------------------------------------ */

export interface EmbedInfo {
  url: string;
  host: string;
  /** Player URL for trusted providers; `null` renders a plain link card. */
  frameUrl: string | null;
}

function playerUrl(u: URL): string | null {
  const host = u.hostname.replace(/^www\./, '');
  const path = u.pathname;
  let m: RegExpMatchArray | null;
  if (host === 'youtube.com' || host === 'youtu.be') {
    const id =
      host === 'youtu.be'
        ? path.slice(1)
        : (u.searchParams.get('v') ?? path.match(/^\/(?:shorts|embed)\/([\w-]+)/)?.[1]);
    return id && /^[\w-]{6,20}$/.test(id) ? `https://www.youtube-nocookie.com/embed/${id}` : null;
  }
  if (host === 'vimeo.com' && (m = path.match(/^\/(\d+)/)))
    return `https://player.vimeo.com/video/${m[1]}`;
  if (host === 'loom.com' && (m = path.match(/^\/share\/(\w+)/)))
    return `https://www.loom.com/embed/${m[1]}`;
  if (host === 'figma.com' && /^\/(file|design|proto|board)\//.test(path))
    return `https://www.figma.com/embed?embed_host=collabdocs&url=${encodeURIComponent(u.href)}`;
  if (host === 'codepen.io' && (m = path.match(/^\/([\w-]+)\/(?:pen|full)\/(\w+)/)))
    return `https://codepen.io/${m[1]}/embed/${m[2]}`;
  if (host === 'open.spotify.com' && (m = path.match(/^\/(track|album|playlist|episode)\/(\w+)/)))
    return `https://open.spotify.com/embed/${m[1]}/${m[2]}`;
  if (
    host === 'docs.google.com' &&
    (m = path.match(/^\/(document|presentation|spreadsheets)\/d\/([\w-]+)/))
  )
    return `https://docs.google.com/${m[1]}/d/${m[2]}/preview`;
  return null;
}

/** Validates a link. Only http(s) is accepted, because URLs also arrive from other users. */
export function parseEmbed(raw: string): EmbedInfo | null {
  const text = raw.trim();
  if (!text || /\s/.test(text) || text.length > 2000) return null;
  try {
    const u = new URL(/^[a-z][a-z\d+.-]*:/i.test(text) ? text : `https://${text}`);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    if (!u.hostname.includes('.')) return null;
    return { url: u.href, host: u.hostname.replace(/^www\./, ''), frameUrl: playerUrl(u) };
  } catch {
    return null;
  }
}

/* Groups ---------------------------------------------------------------------------------------- */

/** `ids` plus everything grouped with any of them. */
export function withGroups(ids: readonly string[], shapes: readonly CanvasShape[]): string[] {
  const picked = new Set(ids);
  const groups = new Set(shapes.flatMap((s) => (picked.has(s.id) && s.groupId ? [s.groupId] : [])));
  if (groups.size === 0) return [...ids];
  for (const s of shapes) if (groups.has(s.groupId)) picked.add(s.id);
  return [...picked];
}
