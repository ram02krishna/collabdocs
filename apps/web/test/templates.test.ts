import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ASSETS, TEMPLATES, textHeight } from '../lib/canvas/library';

test('no template or text preset has a text box too short for its text', () => {
  for (const item of [...TEMPLATES, ...ASSETS]) {
    for (const spec of item.make()) {
      if (spec.kind !== 'text') continue;
      const needed = textHeight(spec.text ?? '', spec.width ?? 0, spec.fontSize ?? 20);
      assert.ok((spec.height ?? 0) >= needed, `${item.id}: "${spec.text}"`);
    }
  }
});
