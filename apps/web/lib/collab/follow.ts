import type { Editor } from '@tiptap/react';
import { relativePositionToAbsolutePosition, ySyncPluginKey } from '@tiptap/y-tiptap';
import * as Y from 'yjs';

export interface AwarenessCursorState {
  anchor?: unknown;
  head?: unknown;
}

export function resolveCollaboratorCursorPos(
  editor: Editor,
  awarenessState: Record<string, unknown> | undefined,
): number | null {
  if (!awarenessState) return null;
  const cursor = awarenessState.cursor as AwarenessCursorState | null | undefined;
  if (!cursor) return null;

  const target = cursor.head ?? cursor.anchor;
  if (!target) return null;

  const yState = ySyncPluginKey.getState(editor.state);
  if (!yState) return null;

  try {
    const rel = Y.createRelativePositionFromJSON(target);
    const pos = relativePositionToAbsolutePosition(
      yState.doc,
      yState.type,
      rel,
      yState.binding.mapping,
    );
    if (pos === null || Number.isNaN(pos)) return null;
    return Math.max(0, Math.min(pos, editor.state.doc.content.size));
  } catch {
    return null;
  }
}

export function scrollEditorToPos(editor: Editor, pos: number): void {
  try {
    const clamped = Math.max(0, Math.min(pos, editor.state.doc.content.size));
    const domPos = editor.view.domAtPos(clamped);
    const el = domPos.node instanceof Element ? domPos.node : domPos.node.parentElement;
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  } catch {
    // Ignore transient DOM mapping mismatches while remote updates settle
  }
}
