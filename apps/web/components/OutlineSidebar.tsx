'use client';

import { useEditorState, type Editor } from '@tiptap/react';
import { ListTree, X } from 'lucide-react';
import { cn } from '@/lib/cn';
import { IconButton } from './ui';

interface OutlineHeading {
  pos: number;
  level: 1 | 2 | 3;
  text: string;
}

export function OutlineSidebar({
  editor,
  open,
  onOpenChange,
}: {
  editor: Editor | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const headings = useEditorState({
    editor,
    selector: ({ editor: e }): OutlineHeading[] => {
      if (!e) return [];
      const items: OutlineHeading[] = [];
      e.state.doc.descendants((node, pos) => {
        if (node.type.name === 'heading') {
          const level = Number(node.attrs.level);
          const text = node.textContent.trim();
          if (text && (level === 1 || level === 2 || level === 3)) {
            items.push({ pos, level, text });
          }
        }
      });
      return items;
    },
  });

  if (!open) return null;

  function jumpToHeading(pos: number) {
    if (!editor) return;
    const targetPos = Math.min(pos + 1, editor.state.doc.content.size);
    editor.chain().focus().setTextSelection(targetPos).scrollIntoView().run();
  }

  return (
    <aside
      aria-label="Document outline"
      className="fixed bottom-0 right-0 top-14 z-30 flex w-full max-w-xs animate-slide-in-right flex-col border-l border-line bg-surface shadow-pop"
    >
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-line px-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <ListTree className="h-4 w-4 text-brand-ink" />
          <span>Outline</span>
          {(headings?.length ?? 0) > 0 ? (
            <span className="rounded-full bg-subtle px-2 py-0.5 text-[11px] font-medium text-muted">
              {headings?.length}
            </span>
          ) : null}
        </div>
        <IconButton label="Close outline" size="sm" onClick={() => onOpenChange(false)}>
          <X className="h-4 w-4" />
        </IconButton>
      </div>

      <div className="flex-1 overflow-y-auto p-2">
        {headings && headings.length > 0 ? (
          <ul className="space-y-0.5">
            {headings.map((h) => (
              <li key={`${h.pos}-${h.text}`}>
                <button
                  type="button"
                  onClick={() => jumpToHeading(h.pos)}
                  className={cn(
                    'w-full truncate rounded-lg px-2.5 py-1.5 text-left text-[13px] transition-colors hover:bg-subtle hover:text-fg',
                    h.level === 1 && 'font-semibold text-fg',
                    h.level === 2 && 'pl-5 font-medium text-muted',
                    h.level === 3 && 'pl-8 text-xs text-muted',
                  )}
                >
                  {h.text}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="flex flex-col items-center px-6 py-14 text-center">
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-2xl bg-subtle text-faint">
              <ListTree className="h-5 w-5" />
            </div>
            <p className="text-sm font-medium">No headings yet</p>
            <p className="mt-1 text-xs text-muted">
              Add H1, H2, or H3 headings to build a clickable outline.
            </p>
          </div>
        )}
      </div>
    </aside>
  );
}
