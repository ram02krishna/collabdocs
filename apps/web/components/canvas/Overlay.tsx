'use client';

import { pinnedPoint, SIDES, worldOutline } from '@/lib/canvas/connectors';
import type { Ref } from 'react';
import type { CanvasShape } from '@collabdocs/crdt';
import {
  boxCorners,
  worldToScreen,
  type Guide,
  type Rect,
  type Vec,
  type Viewport,
} from '@/lib/canvas/geometry';
import type { SelectionFrame } from '@/lib/canvas/handles';
import type { CanvasPresenceUser } from '@/lib/collab/canvasClient';

const BRAND = 'rgb(var(--brand))';
const SURFACE = 'rgb(var(--surface))';

function polygonFor(shape: CanvasShape, vp: Viewport): string {
  if (shape.kind === 'line' || shape.kind === 'arrow') {
    const pad = Math.max(4, shape.strokeWidth);
    return [
      { x: shape.x - pad, y: shape.y - pad },
      { x: shape.x + shape.width + pad, y: shape.y - pad },
      { x: shape.x + shape.width + pad, y: shape.y + shape.height + pad },
      { x: shape.x - pad, y: shape.y + shape.height + pad },
    ]
      .map((p) => worldToScreen(vp, p))
      .map((p) => `${p.x},${p.y}`)
      .join(' ');
  }
  return boxCorners(shape)
    .map((p) => worldToScreen(vp, p))
    .map((p) => `${p.x},${p.y}`)
    .join(' ');
}

function Chip({ x, y, label, color }: { x: number; y: number; label: string; color: string }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect rx={6} height={19} width={label.length * 6.4 + 14} fill={color} />
      <text
        x={7}
        y={13.5}
        fontSize={11}
        fontWeight={600}
        fill="#fff"
        style={{ fontFamily: 'inherit' }}
      >
        {label}
      </text>
    </g>
  );
}

export interface OverlayProps {
  vp: Viewport;
  frame: SelectionFrame | null;
  shapes: CanvasShape[];
  hoverId: string | null;
  selectedIds: string[];
  others: CanvasPresenceUser[];
  marquee: Rect | null;
  editingId: string | null;
  guides: Guide[];
  eraserTrailPath?: string | null;
  eraserCursor?: Vec | null;
  /** The laser trails are drawn straight into this group, without re-rendering React. */
  laserRef?: Ref<SVGGElement>;
  lasso?: Vec[] | null;
  bindHint: string[];
}

/** Screen-space chrome: selection handles, hover outline, marquee, remote cursors. */
export function Overlay({
  vp,
  frame,
  shapes,
  hoverId,
  selectedIds,
  others,
  marquee,
  editingId,
  guides,
  eraserTrailPath,
  eraserCursor,
  laserRef,
  lasso,
  bindHint,
}: OverlayProps) {
  const byId = new Map(shapes.map((s) => [s.id, s]));
  const hovered = hoverId && !selectedIds.includes(hoverId) ? byId.get(hoverId) : undefined;

  const marqueeScreen = marquee
    ? (() => {
        const a = worldToScreen(vp, { x: marquee.x, y: marquee.y });
        return { x: a.x, y: a.y, width: marquee.width * vp.zoom, height: marquee.height * vp.zoom };
      })()
    : null;

  return (
    <svg
      className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
      aria-hidden
      data-testid="canvas-overlay"
    >
      {guides.map((g, i) => {
        const a: Vec = g.axis === 'x' ? { x: g.pos, y: g.from } : { x: g.from, y: g.pos };
        const b: Vec = g.axis === 'x' ? { x: g.pos, y: g.to } : { x: g.to, y: g.pos };
        const sa = worldToScreen(vp, a);
        const sb = worldToScreen(vp, b);
        return (
          <line
            key={i}
            x1={sa.x}
            y1={sa.y}
            x2={sb.x}
            y2={sb.y}
            stroke="#ec4899"
            strokeWidth={1}
            strokeDasharray="4 3"
          />
        );
      })}

      {hovered ? (
        <polygon
          points={polygonFor(hovered, vp)}
          fill="none"
          stroke={BRAND}
          strokeOpacity={0.55}
          strokeWidth={1.5}
          strokeLinejoin="round"
        />
      ) : null}

      {others.flatMap((u) =>
        (u.selection ?? []).map((id) => {
          const shape = byId.get(id);
          if (!shape) return null;
          const first = worldToScreen(vp, { x: shape.x, y: shape.y });
          return (
            <g key={`${u.clientId}-${id}`}>
              <polygon
                points={polygonFor(shape, vp)}
                fill="none"
                stroke={u.color}
                strokeWidth={1.75}
                strokeLinejoin="round"
              />
              <Chip x={first.x} y={first.y - 24} label={u.name} color={u.color} />
            </g>
          );
        }),
      )}

      {bindHint.map((binding) => {
        const [id, anchor = 'auto'] = binding.split('|');
        const s = shapes.find((shape) => shape.id === id);
        if (!s) return null;
        const pin = pinnedPoint(s, anchor);
        const dot = pin ? worldToScreen(vp, pin) : null;
        return (
          <g key={binding} data-testid="bind-hint">
            <polygon
              points={worldOutline(s)
                .map((p) => worldToScreen(vp, p))
                .map((p) => `${p.x},${p.y}`)
                .join(' ')}
              fill="none"
              stroke={BRAND}
              strokeOpacity={0.6}
              strokeWidth={3}
              strokeLinejoin="round"
            />
            {SIDES.map((name) => {
              const p = worldToScreen(vp, pinnedPoint(s, name)!);
              return (
                <circle
                  key={name}
                  cx={p.x}
                  cy={p.y}
                  r={3}
                  fill={SURFACE}
                  stroke={BRAND}
                  strokeWidth={1.5}
                />
              );
            })}
            {dot ? <circle cx={dot.x} cy={dot.y} r={6} fill={BRAND} /> : null}
          </g>
        );
      })}

      {frame ? (
        <g>
          {frame.outline.length > 0 ? (
            <polygon
              points={frame.outline.map((p) => `${p.x},${p.y}`).join(' ')}
              fill="none"
              stroke={BRAND}
              strokeWidth={editingId ? 1.5 : 1.5}
              strokeDasharray={editingId ? '5 4' : undefined}
              strokeLinejoin="round"
            />
          ) : null}
          {!editingId ? (
            <>
              {frame.stem
                ? (() => {
                    const rot = frame.handles.find((h) => h.target.kind === 'rotate');
                    return rot ? (
                      <line
                        x1={frame.stem.x}
                        y1={frame.stem.y}
                        x2={rot.pos.x}
                        y2={rot.pos.y}
                        stroke={BRAND}
                        strokeWidth={1.5}
                      />
                    ) : null;
                  })()
                : null}
              {frame.handles.map((h, i) =>
                h.target.kind === 'resize' ? (
                  <rect
                    key={i}
                    x={h.pos.x - 4.5}
                    y={h.pos.y - 4.5}
                    width={9}
                    height={9}
                    rx={2.5}
                    fill={SURFACE}
                    stroke={BRAND}
                    strokeWidth={1.5}
                  />
                ) : (
                  <circle
                    key={i}
                    cx={h.pos.x}
                    cy={h.pos.y}
                    r={h.target.kind === 'rotate' ? 6 : h.target.kind === 'midpoint' ? 4 : 5.5}
                    fillOpacity={h.target.kind === 'midpoint' ? 0.7 : 1}
                    fill={SURFACE}
                    stroke={BRAND}
                    strokeWidth={1.5}
                  />
                ),
              )}
            </>
          ) : null}
        </g>
      ) : null}

      {marqueeScreen ? (
        <rect
          x={marqueeScreen.x}
          y={marqueeScreen.y}
          width={marqueeScreen.width}
          height={marqueeScreen.height}
          rx={3}
          fill="rgb(var(--brand) / 0.08)"
          stroke={BRAND}
          strokeWidth={1}
        />
      ) : null}

      {lasso && lasso.length > 1 ? (
        <polygon
          points={lasso
            .map((p) => worldToScreen(vp, p))
            .map((p) => `${p.x},${p.y}`)
            .join(' ')}
          fill="rgb(var(--brand) / 0.08)"
          stroke={BRAND}
          strokeWidth={1.25}
          strokeDasharray="5 4"
        />
      ) : null}

      {eraserTrailPath ? (
        <path d={eraserTrailPath} fill="rgb(var(--muted) / 0.35)" data-testid="eraser-trail" />
      ) : null}

      <g ref={laserRef} data-testid="laser-trail" />

      {eraserCursor ? (
        <circle
          cx={eraserCursor.x}
          cy={eraserCursor.y}
          r={6}
          fill="rgb(var(--surface) / 0.85)"
          stroke="rgb(var(--fg) / 0.65)"
          strokeWidth={1.5}
          data-testid="eraser-cursor"
        />
      ) : null}

      {others
        .filter((u) => u.cursor)
        .map((u) => {
          const p = worldToScreen(vp, u.cursor!);
          return (
            <g
              key={u.clientId}
              transform={`translate(${p.x} ${p.y})`}
              style={{ transition: 'transform 90ms linear' }}
            >
              <path
                d="M0 0 L0 15.5 L4.2 11.8 L7 18.2 L9.6 17.1 L6.8 10.8 L12.2 10.8 Z"
                fill={u.color}
                stroke="#fff"
                strokeWidth={1.25}
                strokeLinejoin="round"
              />
              <Chip x={12} y={16} label={u.name} color={u.color} />
            </g>
          );
        })}
    </svg>
  );
}
