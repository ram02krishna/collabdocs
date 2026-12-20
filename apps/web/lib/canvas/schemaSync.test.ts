import { describe, expect, it } from 'vitest';
import { CANVAS_FIELDS } from '@collabdocs/crdt';
import { CANVAS_OP_FIELDS, canvasOpSchema } from '@collabdocs/shared';

describe('canvas wire schema', () => {
  it('accepts exactly the fields the CRDT can write', () => {
    expect([...CANVAS_OP_FIELDS].sort()).toEqual([...CANVAS_FIELDS].sort());
  });

  it('validates an op for every CRDT field', () => {
    for (const field of CANVAS_FIELDS) {
      const result = canvasOpSchema.safeParse({
        shapeId: 's1',
        field,
        value: 1,
        ts: { lamport: 1, clientId: 'c' },
      });
      expect(result.success, field).toBe(true);
    }
  });

  it('rejects unknown fields', () => {
    const result = canvasOpSchema.safeParse({
      shapeId: 's1',
      field: 'script',
      value: 1,
      ts: { lamport: 1, clientId: 'c' },
    });
    expect(result.success).toBe(false);
  });
});
