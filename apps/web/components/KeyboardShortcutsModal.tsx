'use client';

import { Kbd, Modal } from './ui';

const SHORTCUT_GROUPS: Array<{
  title: string;
  items: Array<{ label: string; keys: string[] }>;
}> = [
  {
    title: 'Navigation',
    items: [
      { label: 'Quick search documents', keys: ['Ctrl', 'K'] },
      { label: 'Keyboard shortcuts', keys: ['Ctrl', '/'] },
    ],
  },
  {
    title: 'Document editor',
    items: [
      { label: 'Slash command menu', keys: ['/'] },
      { label: 'Bold / Italic / Underline', keys: ['Ctrl', 'B / I / U'] },
      { label: 'Undo / Redo', keys: ['Ctrl', 'Z / Y'] },
      { label: 'Indent / Outdent in code', keys: ['Tab', 'Shift+Tab'] },
      { label: 'Send comment', keys: ['Ctrl', 'Enter'] },
    ],
  },
  {
    title: 'Canvas tools',
    items: [
      { label: 'Select / Pan / Hand', keys: ['V', 'H'] },
      { label: 'Rectangle / Diamond / Ellipse', keys: ['R', 'D', 'O'] },
      { label: 'Arrow / Line / Pen', keys: ['A', 'L', 'P'] },
      { label: 'Text / Sticky note / Eraser', keys: ['T', 'S', 'E'] },
      { label: 'Toggle grid / Theme / Colors', keys: ['G', 'B', 'C'] },
    ],
  },
];

export function KeyboardShortcutsModal({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Keyboard shortcuts"
      description="Speed up editing documents, sketching on canvas, and navigating workspaces."
      className="max-w-lg"
    >
      <div className="space-y-5">
        {SHORTCUT_GROUPS.map((group) => (
          <div key={group.title}>
            <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-faint">
              {group.title}
            </div>
            <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
              {group.items.map((item) => (
                <li
                  key={item.label}
                  className="flex items-center justify-between gap-3 px-3.5 py-2 text-sm"
                >
                  <span className="text-fg">{item.label}</span>
                  <span className="flex shrink-0 items-center gap-1">
                    {item.keys.map((k) => (
                      <Kbd key={k}>{k}</Kbd>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </Modal>
  );
}
