import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Editor } from '@tiptap/react';
import {
  absolutePositionToRelativePosition,
  relativePositionToAbsolutePosition,
  ySyncPluginKey,
} from '@tiptap/y-tiptap';
import * as Y from 'yjs';
import type { ApiComment, ApiCommentAnchor } from '@/lib/api';

export const commentHighlightPluginKey = new PluginKey<DecorationSet>('commentHighlight');

export function captureSelectionAnchor(editor: Editor): ApiCommentAnchor | null {
  const { from, to } = editor.state.selection;
  if (from === to) return null;

  const yState = ySyncPluginKey.getState(editor.state);
  if (!yState) return null;

  const startRel = absolutePositionToRelativePosition(from, yState.type, yState.binding.mapping);
  const endRel = absolutePositionToRelativePosition(to, yState.type, yState.binding.mapping);
  const quote = editor.state.doc.textBetween(from, to, ' ').slice(0, 200);

  return {
    start: Y.relativePositionToJSON(startRel),
    end: Y.relativePositionToJSON(endRel),
    quote,
  };
}

export function resolveCommentAnchorRange(
  editor: Editor,
  anchor: ApiCommentAnchor,
): { from: number; to: number; text: string } | null {
  const yState = ySyncPluginKey.getState(editor.state);
  if (!yState) return null;

  try {
    const startRel = Y.createRelativePositionFromJSON(anchor.start);
    const endRel = Y.createRelativePositionFromJSON(anchor.end);
    const from = relativePositionToAbsolutePosition(
      yState.doc,
      yState.type,
      startRel,
      yState.binding.mapping,
    );
    const to = relativePositionToAbsolutePosition(
      yState.doc,
      yState.type,
      endRel,
      yState.binding.mapping,
    );
    if (from === null || to === null || to <= from) return null;
    if (from < 0 || to > editor.state.doc.content.size) return null;
    return {
      from,
      to,
      text: editor.state.doc.textBetween(from, to, ' '),
    };
  } catch {
    return null;
  }
}

export const CommentHighlightExtension = Extension.create<{
  getComments: () => ApiComment[];
}>({
  name: 'commentHighlight',

  addOptions() {
    return {
      getComments: () => [],
    };
  },

  addProseMirrorPlugins() {
    const getComments = this.options.getComments;

    return [
      new Plugin({
        key: commentHighlightPluginKey,
        props: {
          decorations(state) {
            const yState = ySyncPluginKey.getState(state);
            if (!yState) return DecorationSet.empty;

            const activeComments = getComments().filter(
              (c) => !c.parentId && c.resolvedAt === null && c.anchor !== null,
            );

            const decorations: Decoration[] = [];
            for (const c of activeComments) {
              if (!c.anchor) continue;
              try {
                const startRel = Y.createRelativePositionFromJSON(c.anchor.start);
                const endRel = Y.createRelativePositionFromJSON(c.anchor.end);
                const from = relativePositionToAbsolutePosition(
                  yState.doc,
                  yState.type,
                  startRel,
                  yState.binding.mapping,
                );
                const to = relativePositionToAbsolutePosition(
                  yState.doc,
                  yState.type,
                  endRel,
                  yState.binding.mapping,
                );
                if (
                  from !== null &&
                  to !== null &&
                  to > from &&
                  from >= 0 &&
                  to <= state.doc.content.size
                ) {
                  decorations.push(
                    Decoration.inline(from, to, {
                      class: 'collab-comment-highlight',
                      'data-comment-id': c.id,
                    }),
                  );
                }
              } catch {
                // Skip invalid anchors
              }
            }

            return DecorationSet.create(state.doc, decorations);
          },
        },
      }),
    ];
  },
});
