import * as Y from 'yjs';
import { describe, expect, it } from 'vitest';
import { extractPlainTextFromYDoc } from './yjsHelpers.js';

function paragraph(doc: Y.Doc, text: string, attrs?: Record<string, unknown>) {
  const p = new Y.XmlElement('paragraph');
  const t = new Y.XmlText();
  p.insert(0, [t]);
  t.insert(0, text, attrs);
  doc.getXmlFragment('content').push([p]);
}

describe('extractPlainTextFromYDoc', () => {
  it('returns text without formatting tags', () => {
    const doc = new Y.Doc();
    const p = new Y.XmlElement('paragraph');
    const t = new Y.XmlText();
    p.insert(0, [t]);
    t.insert(0, 'hello ');
    t.insert(6, 'bold', { bold: true });
    doc.getXmlFragment('content').push([p]);
    const text = extractPlainTextFromYDoc(doc);
    expect(text).toContain('hello bold');
    expect(text).not.toMatch(/[<>]/);
  });

  it('keeps blocks in document order', () => {
    const doc = new Y.Doc();
    paragraph(doc, 'first');
    paragraph(doc, 'second');
    expect(extractPlainTextFromYDoc(doc).indexOf('first')).toBeLessThan(
      extractPlainTextFromYDoc(doc).indexOf('second'),
    );
  });

  it('is empty for an empty document', () => {
    expect(extractPlainTextFromYDoc(new Y.Doc()).trim()).toBe('');
  });
});
