import { describe, expect, it } from 'vitest';
import { CanvasDoc } from '@collabdocs/crdt';
import { CLIPBOARD_MARKER, parseClipboard, serializeShapes } from './clipboard';

describe('clipboard', () => {
  it('round-trips shapes', () => {
    const doc = new CanvasDoc('a');
    doc.createShape({
      id: 's1',
      kind: 'rect',
      x: 5,
      y: 6,
      width: 70,
      height: 40,
      zIndex: 'V',
      fill: '#fff',
      text: 'hi',
    });
    const specs = parseClipboard(serializeShapes(doc.getShapes()));
    expect(specs).toHaveLength(1);
    expect(specs![0]).toMatchObject({
      kind: 'rect',
      x: 5,
      y: 6,
      width: 70,
      height: 40,
      text: 'hi',
    });
    expect(specs![0]).not.toHaveProperty('zIndex');
    expect(specs![0]).not.toHaveProperty('id');
  });

  it('ignores foreign text', () => {
    expect(parseClipboard('hello world')).toBeNull();
    expect(parseClipboard(`${CLIPBOARD_MARKER}not json`)).toBeNull();
  });

  it('drops unknown kinds, unknown keys and malformed values', () => {
    const payload =
      CLIPBOARD_MARKER +
      JSON.stringify([
        { kind: 'script', x: 0, y: 0, width: 1, height: 1 },
        { kind: 'rect', x: 'a', y: 0, width: 1, height: 1 },
        {
          kind: 'rect',
          x: 1,
          y: 2,
          width: 30,
          height: 40,
          evil: 'x',
          text: 5,
          fill: '#abc',
          zIndex: 'zzz',
        },
      ]);
    const specs = parseClipboard(payload)!;
    expect(specs).toHaveLength(1);
    expect(specs[0]).toEqual({ kind: 'rect', x: 1, y: 2, width: 30, height: 40, fill: '#abc' });
  });
});
