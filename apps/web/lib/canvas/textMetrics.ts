import { FONT_STACKS } from './style';
import type { CanvasFontFamily } from '@collabdocs/crdt';

export const LINE_HEIGHT = 1.3;
export const TEXT_PADDING = 10;

let probe: HTMLDivElement | null = null;

/** Height needed to lay out `text` at the given width, measured with a hidden DOM node. */
export function measureTextWidth(
  text: string,
  fontSize: number,
  fontFamily: CanvasFontFamily,
): number {
  if (typeof document === 'undefined') return Math.ceil(text.length * fontSize * 0.6);
  const ctx = document.createElement('canvas').getContext('2d')!;
  ctx.font = `${fontFamily === 'sans' ? 500 : 400} ${fontSize}px ${FONT_STACKS[fontFamily]}`;
  return Math.ceil(Math.max(...text.split('\n').map((line) => ctx.measureText(line).width)));
}

export function measureTextHeight(
  text: string,
  width: number,
  fontSize: number,
  fontFamily: CanvasFontFamily,
): number {
  if (typeof document === 'undefined') return Math.ceil(fontSize * LINE_HEIGHT);
  if (!probe) {
    probe = document.createElement('div');
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText =
      'position:fixed;left:-9999px;top:0;visibility:hidden;pointer-events:none;white-space:pre-wrap;overflow-wrap:anywhere;';
    document.body.appendChild(probe);
  }
  probe.style.width = `${Math.max(10, width)}px`;
  probe.style.fontSize = `${fontSize}px`;
  probe.style.fontFamily = FONT_STACKS[fontFamily];
  probe.style.lineHeight = String(LINE_HEIGHT);
  // Must match the rendered weight, or the last word wraps unexpectedly.
  probe.style.fontWeight = fontFamily === 'sans' ? '500' : '400';
  // A trailing newline would collapse; the zero-width space keeps the last line's height.
  probe.textContent = `${text || ' '}\u200b`;
  return Math.ceil(probe.getBoundingClientRect().height);
}
