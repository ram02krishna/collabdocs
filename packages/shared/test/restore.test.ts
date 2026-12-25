import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as Y from 'yjs';
import {
  CANVAS_REGISTERS_KEY,
  extractPlainTextFromYDoc,
  readCanvasShapes,
  restoreDocContentFromState,
} from '../src/yjsHelpers.js';

function write(doc: Y.Doc, key: string, value: unknown, lamport: number): void {
  doc
    .getMap<string>(CANVAS_REGISTERS_KEY)
    .set(key, JSON.stringify({ value, ts: { lamport, clientId: 'u' } }));
}

test('restoring a canvas reverts edits, removes later shapes and revives deleted ones', () => {
  const live = new Y.Doc();
  write(live, 'a:kind', 'rect', 1);
  write(live, 'a:text', 'before', 2);
  write(live, 'b:kind', 'ellipse', 3);
  const version = Y.encodeStateAsUpdate(live);

  write(live, 'a:text', 'after', 4);
  write(live, 'a:rotation', 45, 5);
  write(live, 'b:deleted', true, 6);
  write(live, 'c:kind', 'sticky', 7);

  restoreDocContentFromState(live, version);

  const shapes = readCanvasShapes(live);
  assert.deepEqual([...shapes.keys()].sort(), ['a', 'b']);
  assert.equal(shapes.get('a')?.text, 'before');
  assert.equal(shapes.get('a')?.rotation, null); // falls back to the default
  const text = JSON.parse(live.getMap<string>(CANVAS_REGISTERS_KEY).get('a:text')!);
  assert.ok(text.ts.lamport > 7, 'restore must win last-write-wins on clients');
});

test('canvas text is included in the searchable text', () => {
  const doc = new Y.Doc();
  write(doc, 'a:kind', 'sticky', 1);
  write(doc, 'a:text', 'release plan', 2);
  assert.equal(extractPlainTextFromYDoc(doc), 'release plan');
});

test('restoring a rich-text document still works', () => {
  const live = new Y.Doc();
  const paragraph = new Y.XmlElement('paragraph');
  paragraph.insert(0, [new Y.XmlText('v1')]);
  live.getXmlFragment('content').insert(0, [paragraph]);
  const version = Y.encodeStateAsUpdate(live);
  (paragraph.get(0) as Y.XmlText).insert(2, ' edited');

  restoreDocContentFromState(live, version);
  assert.equal(extractPlainTextFromYDoc(live), 'v1');
});
