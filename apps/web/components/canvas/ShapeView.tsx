'use client';

import { ImageOff } from 'lucide-react';
import { createContext, memo, useContext, useEffect, useState, type ReactNode } from 'react';
import type { CanvasShape } from '@collabdocs/crdt';
import { api } from '@/lib/api';
import { localPoints, smoothPath, type Vec, pathMiddle, pathPoints } from '@/lib/canvas/geometry';
import { iconFromSrc } from '@/lib/canvas/icons';
import { SKETCHABLE, SketchBody } from './SketchBody';
import { isShapeVariant, variantPath } from '@/lib/canvas/shapePaths';
import { isClosedPath, parseEmbed } from '@/lib/canvas/tools';
import { dashArray, FONT_STACKS, resolveColors } from '@/lib/canvas/style';
import { LINE_HEIGHT, TEXT_PADDING } from '@/lib/canvas/textMetrics';
import type { BoardMode } from './types';

export interface RenderEnv {
  docId: string;
  dark: boolean;
  boardMode?: BoardMode;
  monochrome?: boolean;
}

export const RenderEnvContext = createContext<RenderEnv>({ docId: '', dark: false });

/* -------------------------------------------------------------------------------------------- */
/* Image URL resolution (presigned URLs expire after five minutes)                               */
/* -------------------------------------------------------------------------------------------- */

const URL_TTL_MS = 4 * 60_000;
const urlCache = new Map<string, { url: string; at: number }>();
const inflight = new Map<string, Promise<string>>();

function resolveImage(docId: string, key: string): Promise<string> {
  const cacheKey = `${docId}:${key}`;
  const hit = urlCache.get(cacheKey);
  if (hit && Date.now() - hit.at < URL_TTL_MS) return Promise.resolve(hit.url);
  const pending = inflight.get(cacheKey);
  if (pending) return pending;
  const promise = api
    .resolveUploadUrl(docId, key)
    .then((res) => {
      urlCache.set(cacheKey, { url: res.url, at: Date.now() });
      return res.url;
    })
    .finally(() => inflight.delete(cacheKey));
  inflight.set(cacheKey, promise);
  return promise;
}

/** Remembers a freshly uploaded image's local blob so it shows instantly while the URL resolves. */
const localPreviews = new Map<string, string>();
export function rememberLocalPreview(src: string, blobUrl: string): void {
  localPreviews.set(src, blobUrl);
}

function useResolvedImage(docId: string, src: string): { url: string | null; failed: boolean } {
  const [state, setState] = useState<{ url: string | null; failed: boolean }>(() => ({
    url: localPreviews.get(src) ?? null,
    failed: false,
  }));
  useEffect(() => {
    if (!src.startsWith('obj:') || !docId) {
      setState({ url: null, failed: true });
      return;
    }
    let cancelled = false;
    resolveImage(docId, src.slice(4))
      .then((url) => {
        if (!cancelled) setState({ url, failed: false });
      })
      .catch(() => {
        if (!cancelled) setState((prev) => (prev.url ? prev : { url: null, failed: true }));
      });
    return () => {
      cancelled = true;
    };
  }, [docId, src]);
  return state;
}

/* -------------------------------------------------------------------------------------------- */

export const CENTERED = new Set<CanvasShape['kind']>(['rect', 'ellipse', 'diamond', 'shape']);

export function textInsets(shape: CanvasShape): { x: number; y: number; w: number; h: number } {
  const { width: w, height: h, kind, src } = shape;
  const p = TEXT_PADDING;
  // A line's label sits halfway along its path.
  if (kind === 'line' || kind === 'arrow') {
    const c = pathMiddle(pathPoints(src, localPoints(shape)));
    const lines = shape.text.split('\n');
    const longest = Math.max(...lines.map((line) => line.length));
    const lw = Math.max(40, longest * shape.fontSize * 0.62 + p);
    const lh = lines.length * shape.fontSize * LINE_HEIGHT;
    return { x: c.x - lw / 2, y: c.y - lh / 2, w: lw, h: lh };
  }
  // A frame's name sits above its top edge.
  if (kind === 'frame') return { x: 0, y: -24, w: Math.max(w, 80), h: 22 };
  if (kind === 'ellipse') {
    const ix = Math.max(p, w * 0.14);
    const iy = Math.max(p * 0.6, h * 0.1);
    return { x: ix, y: iy, w: w - ix * 2, h: h - iy * 2 };
  }
  if (kind === 'diamond') {
    const ix = w * 0.25;
    const iy = h * 0.2;
    return { x: ix, y: iy, w: w - ix * 2, h: h - iy * 2 };
  }
  if (kind === 'shape') {
    if (src === 'cylinder') return { x: p, y: h * 0.25, w: w - p * 2, h: h * 0.65 };
    if (src === 'callout') return { x: p, y: p * 0.6, w: w - p * 2, h: h * 0.74 - p };
    if (src === 'triangle') return { x: w * 0.25, y: h * 0.45, w: w * 0.5, h: h * 0.5 };
    const ix = Math.max(p, w * 0.14);
    const iy = Math.max(p * 0.6, h * 0.12);
    return { x: ix, y: iy, w: w - ix * 2, h: h - iy * 2 };
  }
  return { x: p, y: p, w: w - p * 2, h: h - p * 2 };
}

function ArrowHead({
  pts,
  width,
  color,
  variant,
}: {
  pts: Vec[];
  width: number;
  color: string;
  variant: string;
}) {
  if (pts.length < 2 || variant === 'none') return null;
  const tip = pts[pts.length - 1]!;
  let from = pts[pts.length - 2]!;
  // Skip coincident trailing points so the direction is well defined.
  for (let i = pts.length - 2; i >= 0 && Math.hypot(tip.x - from.x, tip.y - from.y) < 0.5; i -= 1) {
    from = pts[i]!;
  }
  const angle = Math.atan2(tip.y - from.y, tip.x - from.x);
  if (variant === 'dot') return <circle cx={tip.x} cy={tip.y} r={3 + width} fill={color} />;
  const size = 9 + width * 2.6;
  const spread = (28 * Math.PI) / 180;
  const a = {
    x: tip.x - Math.cos(angle - spread) * size,
    y: tip.y - Math.sin(angle - spread) * size,
  };
  const b = {
    x: tip.x - Math.cos(angle + spread) * size,
    y: tip.y - Math.sin(angle + spread) * size,
  };
  return (
    <path
      d={`M ${a.x} ${a.y} L ${tip.x} ${tip.y} L ${b.x} ${b.y}${variant === 'triangle' ? ' Z' : ''}`}
      fill={variant === 'triangle' ? color : 'none'}
      stroke={color}
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  );
}

function ImageBody({ shape, stroke }: { shape: CanvasShape; stroke: string }) {
  const env = useContext(RenderEnvContext);
  const { url, failed } = useResolvedImage(env.docId, shape.src);
  const r = Math.min(shape.radius, shape.width / 2, shape.height / 2);
  const clipId = `clip-${shape.id}`;
  return (
    <>
      <defs>
        <clipPath id={clipId}>
          <rect width={shape.width} height={shape.height} rx={r} />
        </clipPath>
      </defs>
      {url ? (
        <image
          href={url}
          width={shape.width}
          height={shape.height}
          preserveAspectRatio="xMidYMid slice"
          clipPath={`url(#${clipId})`}
        />
      ) : (
        <>
          <rect
            width={shape.width}
            height={shape.height}
            rx={r}
            fill={env.dark ? '#232329' : '#eeeef4'}
          />
          {failed ? (
            <foreignObject width={shape.width} height={shape.height}>
              <div className="flex h-full w-full items-center justify-center text-faint">
                <ImageOff style={{ width: 28, height: 28 }} />
              </div>
            </foreignObject>
          ) : null}
        </>
      )}
      {shape.strokeWidth > 0 && shape.stroke !== 'auto' ? (
        <rect
          width={shape.width}
          height={shape.height}
          rx={r}
          fill="none"
          stroke={stroke}
          strokeWidth={shape.strokeWidth}
        />
      ) : null}
    </>
  );
}

function linearPoints(shape: CanvasShape): Vec[] {
  const pts = localPoints(shape);
  if (pts.length >= 2 || shape.kind === 'draw') return pts;
  return [
    { x: 0, y: shape.height / 2 },
    { x: shape.width, y: shape.height / 2 },
  ];
}

const linearPath = (shape: CanvasShape) => pathPoints(shape.src, linearPoints(shape));

/** Hides the stretch of line behind its label. */
function LabelGap({ shape }: { shape: CanvasShape }) {
  const label = textInsets(shape);
  const everywhere = { x: -1e5, y: -1e5, width: 2e5, height: 2e5 };
  return (
    <mask id={`label-gap-${shape.id}`} maskUnits="userSpaceOnUse" {...everywhere}>
      <rect {...everywhere} fill="#fff" />
      <rect x={label.x} y={label.y} width={label.w} height={label.h} rx={4} fill="#000" />
    </mask>
  );
}

function Heads({ shape, path, color }: { shape: CanvasShape; path: Vec[]; color: string }) {
  return (
    <>
      <ArrowHead
        pts={path}
        width={shape.strokeWidth}
        color={color}
        variant={shape.endHead || (shape.kind === 'arrow' ? 'arrow' : 'none')}
      />
      <ArrowHead
        pts={[...path].reverse()}
        width={shape.strokeWidth}
        color={color}
        variant={shape.startHead || 'none'}
      />
    </>
  );
}

export interface ShapeViewProps {
  shape: CanvasShape;
  /** Hide the label while an editor overlay is showing it. */
  hideText?: boolean;
  faded?: boolean;
}

function ShapeViewImpl({ shape, hideText, faded }: ShapeViewProps) {
  const env = useContext(RenderEnvContext);
  const effectiveDark = env.monochrome
    ? env.dark && env.boardMode !== 'chalkboard'
    : env.dark || env.boardMode === 'chalkboard';
  const colors = resolveColors(shape, effectiveDark, Boolean(env.monochrome));
  const { width: w, height: h } = shape;
  const dash = dashArray(shape.strokeStyle, shape.strokeWidth);
  const paint = {
    fill: colors.fill,
    stroke: shape.strokeWidth > 0 ? colors.stroke : 'none',
    strokeWidth: shape.strokeWidth,
    strokeDasharray: dash,
    strokeLinecap: shape.strokeStyle === 'dotted' ? ('round' as const) : undefined,
    strokeLinejoin: 'round' as const,
  };
  const radius = Math.min(shape.radius, w / 2, h / 2);
  const hasLabel =
    !hideText &&
    shape.text !== '' &&
    shape.kind !== 'draw' &&
    shape.kind !== 'icon' &&
    shape.kind !== 'image' &&
    shape.kind !== 'frame' &&
    shape.kind !== 'embed';

  let body: ReactNode;
  switch (shape.kind) {
    case 'ellipse':
      body = <ellipse cx={w / 2} cy={h / 2} rx={w / 2} ry={h / 2} {...paint} />;
      break;
    case 'diamond':
      body = <polygon points={`${w / 2},0 ${w},${h / 2} ${w / 2},${h} 0,${h / 2}`} {...paint} />;
      break;
    case 'sticky':
      body = (
        <rect
          width={w}
          height={h}
          rx={radius}
          {...paint}
          stroke={env.monochrome ? colors.stroke : 'none'}
          strokeWidth={env.monochrome ? 1.5 : 0}
          filter="url(#sticky-shadow)"
        />
      );
      break;
    case 'text':
      body =
        colors.fill !== 'transparent' ? (
          <rect width={w} height={h} rx={radius} fill={colors.fill} />
        ) : null;
      break;
    case 'shape': {
      if (isShapeVariant(shape.src)) {
        const { d, extra } = variantPath(shape.src, w, h);
        body = (
          <>
            <path d={d} {...paint} />
            {extra ? <path d={extra} {...paint} fill="none" /> : null}
          </>
        );
      } else {
        body = <rect width={w} height={h} rx={radius} {...paint} />;
      }
      break;
    }
    case 'icon': {
      const Icon = iconFromSrc(shape.src);
      body = Icon ? (
        <Icon
          width={w}
          height={h}
          size={Math.min(w, h)}
          color={colors.stroke}
          strokeWidth={shape.strokeWidth}
          absoluteStrokeWidth
          fill={colors.fill}
        />
      ) : (
        <rect
          width={w}
          height={h}
          rx={8}
          fill="none"
          stroke={colors.stroke}
          strokeDasharray="4 4"
        />
      );
      break;
    }
    case 'frame':
      body = (
        <>
          <rect width={w} height={h} rx={radius} {...paint} strokeOpacity={0.45} />
          {!hideText ? (
            <text x={2} y={-8} fontSize={14} fontWeight={600} fill={colors.text} opacity={0.65}>
              {shape.text || 'Frame'}
            </text>
          ) : null}
        </>
      );
      break;
    case 'embed': {
      const info = parseEmbed(shape.src);
      const ink = effectiveDark ? '#ecebf5' : '#1f1f2e';
      body = (
        <>
          <rect
            width={w}
            height={h}
            rx={8}
            fill={effectiveDark ? '#232329' : '#f3f4f8'}
            stroke={ink}
            strokeOpacity={0.25}
          />
          <svg width={w} height={h} fill={ink} textAnchor="middle">
            <text x="50%" y="46%" fontSize={16} fontWeight={600}>
              {info?.host ?? 'Invalid link'}
            </text>
            <text x="50%" y="46%" dy={24} fontSize={12} opacity={0.65}>
              {info ? (info.frameUrl ? 'Double-click to interact' : 'Double-click to open') : ''}
            </text>
          </svg>
        </>
      );
      break;
    }
    case 'image':
      body = <ImageBody shape={shape} stroke={colors.stroke} />;
      break;
    case 'line':
    case 'arrow':
    case 'draw': {
      const pts = linearPoints(shape);
      const path = shape.kind === 'draw' ? pts : linearPath(shape);
      const stroke = {
        fill: shape.kind !== 'arrow' && isClosedPath(shape) ? colors.fill : 'none',
        stroke: colors.stroke,
        strokeWidth: shape.strokeWidth,
        strokeDasharray: dash,
        strokeLinecap: 'round' as const,
        strokeLinejoin: 'round' as const,
      };
      body =
        shape.kind === 'draw' ? (
          <path d={smoothPath(pts)} {...stroke} />
        ) : (
          <>
            {shape.text ? <LabelGap shape={shape} /> : null}
            <polyline
              points={path.map((p) => `${p.x},${p.y}`).join(' ')}
              mask={shape.text ? `url(#label-gap-${shape.id})` : undefined}
              {...stroke}
            />
            <Heads shape={shape} path={path} color={colors.stroke} />
          </>
        );
      break;
    }
    default:
      body = <rect width={w} height={h} rx={radius} {...paint} />;
  }

  const inset = textInsets(shape);
  const linear = shape.kind === 'line' || shape.kind === 'arrow';
  const freeText = linear || shape.kind === 'text';
  const vertical = CENTERED.has(shape.kind) ? 'center' : 'flex-start';
  const sketch = env.boardMode === 'sketch';
  let renderedBody = body;
  if (sketch && SKETCHABLE.has(shape.kind)) {
    const path = linear ? linearPath(shape) : undefined;
    renderedBody = (
      <>
        <SketchBody
          shape={shape}
          path={path}
          fill={path && (shape.kind === 'arrow' || !isClosedPath(shape)) ? 'none' : colors.fill}
          stroke={colors.stroke}
          dash={dash}
          mask={path && shape.text ? `url(#label-gap-${shape.id})` : undefined}
        />
        {path ? (
          <>
            {shape.text ? <LabelGap shape={shape} /> : null}
            <Heads shape={shape} path={path} color={colors.stroke} />
          </>
        ) : null}
      </>
    );
  } else if (sketch && shape.kind !== 'image' && shape.kind !== 'embed') {
    renderedBody = <g filter="url(#sketch-rough)">{body}</g>;
  }

  return (
    <g
      transform={`translate(${shape.x} ${shape.y})${shape.rotation ? ` rotate(${shape.rotation} ${w / 2} ${h / 2})` : ''}`}
      opacity={(shape.opacity / 100) * (faded ? 0.25 : 1)}
      style={{ transition: 'opacity 150ms ease-out' }}
      data-shape-id={shape.id}
    >
      <g
        style={{
          transform: faded ? 'scale(0.94)' : 'scale(1)',
          transformBox: 'fill-box',
          transformOrigin: 'center',
          transition: 'transform 150ms ease-out',
        }}
      >
        {renderedBody}
        {hasLabel ? (
          <foreignObject
            x={inset.x}
            y={inset.y}
            width={Math.max(0, inset.w)}
            height={Math.max(0, inset.h)}
            // Free text has no box to stay inside, so never cut it off.
            overflow={freeText ? 'visible' : undefined}
          >
            <div
              style={{
                display: 'flex',
                alignItems: vertical,
                width: '100%',
                height: '100%',
                overflow: freeText ? 'visible' : 'hidden',
                color: colors.text,
                fontSize: shape.fontSize,
                fontFamily: FONT_STACKS[shape.fontFamily],
                lineHeight: LINE_HEIGHT,
                fontWeight: shape.fontFamily === 'sans' ? 500 : 400,
              }}
            >
              <div
                className="canvas-shape-text"
                style={{
                  width: '100%',
                  textAlign: linear ? 'center' : shape.textAlign,
                  whiteSpace:
                    linear || (shape.kind === 'text' && shape.src === 'auto') ? 'pre' : undefined,
                }}
              >
                {shape.text}
              </div>
            </div>
          </foreignObject>
        ) : null}
      </g>
    </g>
  );
}

function sameShape(a: ShapeViewProps, b: ShapeViewProps): boolean {
  if (a.hideText !== b.hideText || a.faded !== b.faded) return false;
  const x = a.shape as unknown as Record<string, unknown>;
  const y = b.shape as unknown as Record<string, unknown>;
  for (const key in x) if (x[key] !== y[key]) return false;
  return true;
}

export const ShapeView = memo(ShapeViewImpl, sameShape);

/** Shared SVG defs (sticky-note shadow). Render once inside every SVG that draws shapes. */
export function StageDefs() {
  return (
    <defs>
      <filter id="sticky-shadow" x="-10%" y="-10%" width="125%" height="135%">
        <feDropShadow dx="0" dy="3" stdDeviation="3.5" floodColor="#1f1f2e" floodOpacity="0.16" />
      </filter>
      <filter id="sketch-rough" x="-8%" y="-8%" width="116%" height="116%">
        <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" result="noise" />
        <feDisplacementMap
          in="SourceGraphic"
          in2="noise"
          scale="2.5"
          xChannelSelector="R"
          yChannelSelector="G"
        />
      </filter>
    </defs>
  );
}
