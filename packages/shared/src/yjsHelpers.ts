import * as Y from 'yjs';

/** Y.Map holding the canvas LWW registers, keyed `shapeId:field`, each a JSON `{ value, ts }`. */
export const CANVAS_REGISTERS_KEY = 'canvas_registers';

export interface CanvasRegister {
  value: unknown;
  ts: { lamport: number; clientId: string };
}

export function parseCanvasRegister(raw: string | undefined): CanvasRegister | null {
  if (!raw) return null;
  try {
    const reg = JSON.parse(raw) as CanvasRegister;
    return typeof reg?.ts?.lamport === 'number' && typeof reg.ts.clientId === 'string' ? reg : null;
  } catch {
    return null;
  }
}

function splitRegisterKey(key: string): { shapeId: string; field: string } | null {
  const sep = key.lastIndexOf(':');
  return sep > 0 ? { shapeId: key.slice(0, sep), field: key.slice(sep + 1) } : null;
}

/** Groups registers into shapes (field name to value), leaving out deleted ones. */
export function readCanvasShapes(doc: Y.Doc): Map<string, Record<string, unknown>> {
  const shapes = new Map<string, Record<string, unknown>>();
  for (const [key, raw] of doc.getMap<string>(CANVAS_REGISTERS_KEY).entries()) {
    const parsed = splitRegisterKey(key);
    const reg = parseCanvasRegister(raw);
    if (!parsed || !reg) continue;
    const shape = shapes.get(parsed.shapeId) ?? {};
    shape[parsed.field] = reg.value;
    shapes.set(parsed.shapeId, shape);
  }
  for (const [id, shape] of shapes) {
    if (shape.deleted === true || typeof shape.kind !== 'string') shapes.delete(id);
  }
  return shapes;
}

/**
 * Brings the live canvas to the version's state by writing NEW registers with a later
 * timestamp, so clients (which apply last-write-wins) accept the restore.
 */
function restoreCanvasRegisters(liveDoc: Y.Doc, versionDoc: Y.Doc): void {
  const live = liveDoc.getMap<string>(CANVAS_REGISTERS_KEY);
  const version = versionDoc.getMap<string>(CANVAS_REGISTERS_KEY);
  if (live.size === 0 && version.size === 0) return;

  let lamport = 0;
  for (const map of [live, version]) {
    for (const raw of map.values()) {
      lamport = Math.max(lamport, parseCanvasRegister(raw)?.ts.lamport ?? 0);
    }
  }
  const ts = { lamport: lamport + 1, clientId: 'restore' };

  const keys = new Set([...live.keys(), ...version.keys()]);
  const versionShapes = readCanvasShapes(versionDoc);
  // A shape created after the version has no `deleted` register there: tombstone it.
  for (const shapeId of readCanvasShapes(liveDoc).keys()) {
    if (!versionShapes.has(shapeId)) keys.add(`${shapeId}:deleted`);
  }

  for (const key of keys) {
    const parsed = splitRegisterKey(key);
    if (!parsed) continue;
    const target = parseCanvasRegister(version.get(key));
    const current = parseCanvasRegister(live.get(key));
    let value: unknown;
    if (parsed.field === 'deleted') {
      value = !versionShapes.has(parsed.shapeId);
    } else if (!versionShapes.has(parsed.shapeId)) {
      continue; // The shape is being deleted; its other fields do not matter.
    } else {
      // `null` makes readers fall back to the field's default.
      value = target ? target.value : null;
    }
    if (current && JSON.stringify(current.value) === JSON.stringify(value)) continue;
    live.set(key, JSON.stringify({ value, ts }));
  }
}

/** Plain string content of a Y.XmlText, without the formatting tags `toString()` would add. */
function xmlTextToPlain(node: Y.XmlText): string {
  let out = '';
  for (const op of node.toDelta() as Array<{ insert?: unknown }>) {
    if (typeof op.insert === 'string') out += op.insert;
  }
  return out;
}

/**
 * Walks a node and appends one line per block. Inline text of an element is
 * gathered in document order; nested elements flush the pending inline text
 * first so line order matches what the user sees.
 */
function collectXmlText(node: Y.XmlElement | Y.XmlText | Y.XmlFragment, lines: string[]): void {
  if (node instanceof Y.XmlText) {
    const text = xmlTextToPlain(node);
    if (text.length > 0) lines.push(text);
    return;
  }

  let inline = '';
  const flush = (): void => {
    if (inline.length > 0) lines.push(inline);
    inline = '';
  };

  for (const child of node.toArray()) {
    if (child instanceof Y.XmlText) {
      inline += xmlTextToPlain(child);
    } else if (child instanceof Y.XmlElement) {
      flush();
      collectXmlText(child, lines);
    }
  }
  flush();
}

/**
 * Extracts readable plain text from a Y.Doc (supporting both TipTap's XmlFragment('content')
 * and plain Y.Text('content')).
 */
export function extractPlainTextFromYDoc(doc: Y.Doc): string {
  const canvasText = [...readCanvasShapes(doc).values()]
    .map((shape) => shape.text)
    .filter((text): text is string => typeof text === 'string' && text.trim().length > 0);
  return [extractContentText(doc), ...canvasText].filter(Boolean).join('\n');
}

function extractContentText(doc: Y.Doc): string {
  const shared = doc.share.get('content');
  if (shared instanceof Y.Text) {
    return shared.toString();
  }

  const fragment = doc.getXmlFragment('content');
  if (fragment.length === 0) {
    return '';
  }

  const lines: string[] = [];
  for (const child of fragment.toArray()) {
    if (child instanceof Y.XmlElement || child instanceof Y.XmlText) {
      collectXmlText(child, lines);
    }
  }
  return lines.join('\n').trim();
}

/**
 * Restores a document forward in time without rewinding CRDT history:
 * loads the target snapshot into a temporary Y.Doc, then replaces the live
 * 'content' fragment/text and canvas registers inside a single Yjs transaction.
 */
export function restoreDocContentFromState(
  liveDoc: Y.Doc,
  versionState: Uint8Array,
  origin: unknown = 'restore',
): void {
  const tempDoc = new Y.Doc();
  try {
    Y.applyUpdate(tempDoc, versionState);
    const tempShared = tempDoc.share.get('content');

    liveDoc.transact(() => {
      restoreCanvasRegisters(liveDoc, tempDoc);

      if (tempShared instanceof Y.Text) {
        const liveText = liveDoc.getText('content');
        if (liveText.length > 0) {
          liveText.delete(0, liveText.length);
        }
        const restoredText = tempShared.toString();
        if (restoredText.length > 0) {
          liveText.insert(0, restoredText);
        }
        return;
      }

      const oldFragment = tempDoc.getXmlFragment('content');
      const liveFragment = liveDoc.getXmlFragment('content');
      if (liveFragment.length > 0) {
        liveFragment.delete(0, liveFragment.length);
      }

      const clones: Array<Y.XmlElement | Y.XmlText> = [];
      for (const child of oldFragment.toArray()) {
        if (child instanceof Y.XmlElement || child instanceof Y.XmlText) {
          clones.push(child.clone());
        }
      }
      if (clones.length > 0) {
        liveFragment.insert(0, clones);
      }
    }, origin);
  } finally {
    tempDoc.destroy();
  }
}
