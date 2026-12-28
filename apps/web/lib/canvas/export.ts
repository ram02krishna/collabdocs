import type { CanvasShape } from '@collabdocs/crdt';
import type { BoardMode } from '@/components/canvas/types';
import { boxBounds, type Rect } from './geometry';

export interface ExportOptions {
  background: string;
  monochrome?: boolean;
  padding?: number;
  filename?: string;
  /** Restricts the export to these shape ids (used to export one frame). */
  only?: ReadonlySet<string>;
}

export function boardBackground(mode: BoardMode, dark: boolean): string {
  if (mode === 'chalkboard') return '#35684e';
  if (mode === 'sketch') return dark ? '#231f1a' : '#fbf8f1';
  return dark ? '#121212' : '#ffffff';
}

export function computeExportBounds(shapes: readonly CanvasShape[], padding = 32): Rect {
  if (shapes.length === 0) {
    return { x: -400, y: -300, width: 800, height: 600 };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const shape of shapes) {
    const b = boxBounds(shape);
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.width);
    maxY = Math.max(maxY, b.y + b.height);
  }
  return {
    x: Math.floor(minX - padding),
    y: Math.floor(minY - padding),
    width: Math.max(1, Math.ceil(maxX - minX + padding * 2)),
    height: Math.max(1, Math.ceil(maxY - minY + padding * 2)),
  };
}

/** An exported file can't load remote images, so each one is embedded as a data URL. */
async function inlineImages(root: Element): Promise<void> {
  await Promise.all(
    Array.from(root.querySelectorAll('image')).map(async (image) => {
      const href = image.getAttribute('href');
      if (!href || href.startsWith('data:')) return;
      try {
        const res = await fetch(href);
        if (!res.ok) return;
        const blob = await res.blob();
        const data = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as string);
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(blob);
        });
        image.setAttribute('href', data);
      } catch {
        // Leave the link in place if the image can't be fetched.
      }
    }),
  );
}

export async function buildExportSvgString(
  svgEl: SVGSVGElement,
  shapes: readonly CanvasShape[],
  options: ExportOptions,
): Promise<{ svg: string; width: number; height: number }> {
  const { only } = options;
  const included = only ? shapes.filter((s) => only.has(s.id)) : shapes;
  const bounds = computeExportBounds(included, options.padding ?? 32);
  const svgNS = 'http://www.w3.org/2000/svg';
  const doc = svgEl.ownerDocument;
  const exportSvg = doc.createElementNS(svgNS, 'svg');

  exportSvg.setAttribute('xmlns', svgNS);
  exportSvg.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
  exportSvg.setAttribute('viewBox', `${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}`);
  exportSvg.setAttribute('width', String(bounds.width));
  exportSvg.setAttribute('height', String(bounds.height));
  if (options.monochrome) {
    exportSvg.setAttribute('style', 'filter: grayscale(100%) contrast(1.1);');
  }

  const defs = svgEl.querySelector('defs');
  if (defs) {
    exportSvg.appendChild(defs.cloneNode(true));
  }

  const bgRect = doc.createElementNS(svgNS, 'rect');
  bgRect.setAttribute('x', String(bounds.x));
  bgRect.setAttribute('y', String(bounds.y));
  bgRect.setAttribute('width', String(bounds.width));
  bgRect.setAttribute('height', String(bounds.height));
  bgRect.setAttribute('fill', options.background);
  exportSvg.appendChild(bgRect);

  const worldGroup = svgEl.querySelector('g');
  if (worldGroup) {
    const contentGroup = doc.createElementNS(svgNS, 'g');
    for (const child of Array.from(worldGroup.childNodes)) {
      const id = (child as Element).getAttribute?.('data-shape-id');
      if (only && (!id || !only.has(id))) continue;
      contentGroup.appendChild(child.cloneNode(true));
    }
    exportSvg.appendChild(contentGroup);
  }

  await inlineImages(exportSvg);
  const serializer = new XMLSerializer();
  const xml = serializer.serializeToString(exportSvg);
  return {
    svg: `<?xml version="1.0" encoding="UTF-8"?>\n${xml}`,
    width: bounds.width,
    height: bounds.height,
  };
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportCanvasToSvg(
  svgEl: SVGSVGElement,
  shapes: readonly CanvasShape[],
  options: ExportOptions,
): Promise<void> {
  const { svg } = await buildExportSvgString(svgEl, shapes, options);
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  triggerDownload(blob, options.filename ?? 'collabdocs-canvas.svg');
}

export async function renderCanvasPngBlob(
  svgEl: SVGSVGElement,
  shapes: readonly CanvasShape[],
  options: ExportOptions,
): Promise<Blob> {
  const { svg, width, height } = await buildExportSvgString(svgEl, shapes, options);
  // A data URL (not a blob URL) keeps the canvas readable when the SVG contains HTML text.
  const svgUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Failed to render canvas for PNG export'));
      image.src = svgUrl;
    });

    // Stay within mobile canvas limits without distorting the aspect ratio.
    const scale = Math.min(
      2,
      8192 / Math.max(width, height),
      Math.sqrt(16_000_000 / (width * height)),
    );
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(width * scale));
    canvas.height = Math.max(1, Math.floor(height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context is unavailable');

    ctx.fillStyle = options.background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (options.monochrome) {
      ctx.filter = 'grayscale(100%) contrast(1.1)';
    }
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('PNG export produced an empty image'));
      }, 'image/png');
    });
  }
}

export async function exportCanvasToPng(
  svgEl: SVGSVGElement,
  shapes: readonly CanvasShape[],
  options: ExportOptions,
): Promise<void> {
  const pngBlob = await renderCanvasPngBlob(svgEl, shapes, options);
  triggerDownload(pngBlob, options.filename ?? 'collabdocs-canvas.png');
}

export async function copyCanvasAsPng(
  svgEl: SVGSVGElement,
  shapes: readonly CanvasShape[],
  options: ExportOptions,
): Promise<void> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.clipboard?.write ||
    typeof ClipboardItem === 'undefined'
  ) {
    throw new Error('Clipboard image copy is not supported in this browser');
  }
  const pngBlob = await renderCanvasPngBlob(svgEl, shapes, options);
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
}

export function exportCanvasAsJson(
  shapes: readonly CanvasShape[],
  meta: { boardMode: BoardMode; monochrome: boolean; filename?: string },
): void {
  const payload = JSON.stringify(
    {
      app: 'CollabDocs',
      version: 1,
      boardMode: meta.boardMode,
      monochrome: meta.monochrome,
      shapes,
    },
    null,
    2,
  );
  const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
  triggerDownload(blob, meta.filename ?? 'collabdocs-canvas.json');
}
