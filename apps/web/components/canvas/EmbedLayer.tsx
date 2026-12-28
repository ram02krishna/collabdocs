'use client';

import type { CanvasShape } from '@collabdocs/crdt';
import type { Viewport } from '@/lib/canvas/geometry';
import { parseEmbed } from '@/lib/canvas/tools';

/**
 * Live players sit in an HTML layer above the drawing (iframes inside SVG are unreliable).
 * They ignore the pointer until double-clicked, so they can be moved like any other shape.
 */
export function EmbedLayer({
  shapes,
  vp,
  activeId,
}: {
  shapes: CanvasShape[];
  vp: Viewport;
  activeId: string | null;
}) {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      {shapes.map((s) => {
        const info = s.kind === 'embed' ? parseEmbed(s.src) : null;
        if (!info?.frameUrl) return null;
        return (
          <iframe
            key={s.id}
            src={info.frameUrl}
            title={`Embedded ${info.host}`}
            sandbox="allow-scripts allow-same-origin allow-popups allow-presentation"
            allow="fullscreen; encrypted-media; picture-in-picture"
            referrerPolicy="strict-origin-when-cross-origin"
            loading="lazy"
            className="absolute left-0 top-0 origin-top-left rounded-lg border-0 bg-black"
            style={{
              width: s.width,
              height: s.height,
              opacity: s.opacity / 100,
              pointerEvents: activeId === s.id ? 'auto' : 'none',
              transform: `translate(${s.x * vp.zoom + vp.x}px, ${s.y * vp.zoom + vp.y}px) scale(${vp.zoom}) translate(${s.width / 2}px, ${s.height / 2}px) rotate(${s.rotation}deg) translate(${-s.width / 2}px, ${-s.height / 2}px)`,
            }}
          />
        );
      })}
    </div>
  );
}
