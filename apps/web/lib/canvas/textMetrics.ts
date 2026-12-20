import { FONT_STACKS } from './style';
import type { CanvasFontFamily } from '@collabdocs/crdt';

export const LINE_HEIGHT = 1.3;
export const TEXT_PADDING = 10;

let probe: HTMLDivElement | null = null;

/** Height needed to lay out `text` at the given width, measured with a hidden DOM node. */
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
  // A trailing newline would collapse; the zero-width space keeps the last line's height.
  probe.textContent = `${text || ' '}\u200b`;
  return Math.ceil(probe.getBoundingClientRect().height);
}
