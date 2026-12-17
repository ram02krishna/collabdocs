import { describe, expect, it } from 'vitest';
import { resolveCollaboratorCursorPos } from '../follow';

describe('resolveCollaboratorCursorPos', () => {
  it('returns null when awareness state or cursor is absent', () => {
    const fakeEditor = { state: { doc: { content: { size: 10 } } } } as never;
    expect(resolveCollaboratorCursorPos(fakeEditor, undefined)).toBeNull();
    expect(resolveCollaboratorCursorPos(fakeEditor, { user: { name: 'Alice' } })).toBeNull();
    expect(
      resolveCollaboratorCursorPos(fakeEditor, {
        cursor: { head: null, anchor: null },
      }),
    ).toBeNull();
  });
});
