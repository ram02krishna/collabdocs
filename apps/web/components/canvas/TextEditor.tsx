'use client';

import { useLayoutEffect, useRef } from 'react';
import type { CanvasShape } from '@collabdocs/crdt';
import type { Viewport } from '@/lib/canvas/geometry';
import { FONT_STACKS, resolveColors } from '@/lib/canvas/style';
import { LINE_HEIGHT } from '@/lib/canvas/textMetrics';
import { CENTERED, textInsets } from './ShapeView';

/**
 * In-place text editor. A plain textarea positioned over the shape in screen space, so it stays
 * crisp at every zoom level and follows the shape's rotation.
 */
export function TextEditor({
  shape,
  vp,
  dark,
  monochrome = false,
  value,
  onChange,
  onCommit,
}: {
  shape: CanvasShape;
  vp: Viewport;
  dark: boolean;
  monochrome?: boolean;
  value: string;
  onChange: (value: string) => void;
  onCommit: () => void;
}) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  const doneRef = useRef(false);
  const colors = resolveColors(shape, dark, monochrome);
  const inset = textInsets(shape);
  const z = vp.zoom;
  const linear = shape.kind === 'line' || shape.kind === 'arrow';
  const centered = linear || CENTERED.has(shape.kind);
  const multiline = shape.kind === 'text' || shape.kind === 'sticky';

  const autoWidth = linear || (shape.kind === 'text' && shape.src === 'auto');

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [value, z, shape.width, shape.fontSize]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
    // Selecting everything makes "double-click, type to replace" the fast path.
    if (el.value) el.select();
  }, []);

  function finish() {
    if (doneRef.current) return;
    doneRef.current = true;
    onCommit();
  }

  return (
    <div
      className="pointer-events-none absolute"
      style={{
        left: shape.x * z + vp.x,
        top: shape.y * z + vp.y,
        width: shape.width * z,
        height: shape.height * z,
        transform: shape.rotation ? `rotate(${shape.rotation}deg)` : undefined,
        transformOrigin: 'center',
        opacity: shape.opacity / 100,
      }}
    >
      <div
        className="absolute flex"
        style={{
          left: inset.x * z,
          top: inset.y * z,
          width: inset.w * z,
          height: inset.h * z,
          alignItems: centered ? 'center' : 'flex-start',
        }}
      >
        <textarea
          ref={ref}
          value={value}
          rows={1}
          wrap={autoWidth ? 'off' : 'soft'}
          spellCheck={false}
          aria-label="Text content"
          onChange={(e) => onChange(e.target.value)}
          onBlur={finish}
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Escape') {
              e.preventDefault();
              finish();
            } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              finish();
            } else if (e.key === 'Enter' && !e.shiftKey && !multiline) {
              e.preventDefault();
              finish();
            }
          }}
          className="pointer-events-auto block w-full resize-none overflow-hidden bg-transparent p-0 outline-none focus-visible:ring-0 focus-visible:ring-offset-0"
          style={{
            fontSize: shape.fontSize * z,
            fontFamily: FONT_STACKS[shape.fontFamily],
            fontWeight: shape.fontFamily === 'sans' ? 500 : 400,
            lineHeight: LINE_HEIGHT,
            textAlign: linear ? 'center' : shape.textAlign,
            color: colors.text,
            caretColor: 'rgb(var(--brand))',
            whiteSpace: autoWidth ? 'pre' : undefined,
          }}
        />
      </div>
    </div>
  );
}
