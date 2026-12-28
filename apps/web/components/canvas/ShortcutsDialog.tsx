'use client';

import { Kbd, Modal } from '../ui';

const GROUPS: Array<{ title: string; rows: Array<[string, string[]]> }> = [
  {
    title: 'Tools',
    rows: [
      ['Select', ['V']],
      ['Hand (pan)', ['H']],
      ['Rectangle', ['R']],
      ['Diamond', ['D']],
      ['Ellipse', ['O']],
      ['Arrow', ['A']],
      ['Line', ['L']],
      ['Pencil', ['P']],
      ['Text', ['T']],
      ['Sticky note', ['S']],
      ['Image', ['9']],
      ['Frame', ['F']],
      ['Draw to shape', ['⇧', 'X']],
      ['Bucket fill', ['B']],
      ['Eraser', ['E']],
      ['Laser pointer', ['K']],
      ['Keep tool active', ['Q']],
    ],
  },
  {
    title: 'Edit',
    rows: [
      ['Undo', ['⌘', 'Z']],
      ['Redo', ['⇧', '⌘', 'Z']],
      ['Copy / cut / paste', ['⌘', 'C · X · V']],
      ['Duplicate', ['⌘', 'D']],
      ['Select all', ['⌘', 'A']],
      ['Delete', ['⌫']],
      ['Edit text', ['Enter']],
      ['Nudge', ['← ↑ → ↓']],
      ['Nudge by 10', ['⇧', '← ↑ → ↓']],
      ['Lock / unlock', ['⇧', '⌘', 'L']],
      ['Copy style', ['⌘', 'Alt', 'C']],
      ['Paste style', ['⌘', 'Alt', 'V']],
    ],
  },
  {
    title: 'Arrange',
    rows: [
      ['Bring forward', ['⌘', ']']],
      ['Send backward', ['⌘', '[']],
      ['Bring to front', ['⇧', '⌘', ']']],
      ['Send to back', ['⇧', '⌘', '[']],
      ['Group', ['⌘', 'G']],
      ['Ungroup', ['⇧', '⌘', 'G']],
      ['Flip horizontal', ['⇧', 'H']],
      ['Flip vertical', ['⇧', 'V']],
    ],
  },
  {
    title: 'View',
    rows: [
      ['Pan', ['Space', '+ drag']],
      ['Zoom', ['⌘', 'scroll']],
      ['Zoom in / out', ['⌘', '+ / −']],
      ['Zoom to 100%', ['⌘', '0']],
      ['Zoom to fit', ['⇧', '1']],
      ['Zoom to selection', ['⇧', '2']],
      ['Toggle dot grid', ['G']],
      ['Cycle board style', ['⇧', 'B']],
      ['Black & white mode', ['M']],
      ['Random colors', ['C']],
      ['Keyboard shortcuts', ['?']],
    ],
  },
  {
    title: 'While dragging',
    rows: [
      ['Duplicate while moving', ['Alt', '+ drag']],
      ['Keep proportions', ['⇧']],
      ['Resize from centre', ['Alt']],
      ['Snap angle to 15°', ['⇧']],
      ['Add to selection', ['⇧', '+ click']],
      ['Place arrow or line points', ['Click']],
      ['Finish placed path', ['Enter']],
    ],
  },
];

export function ShortcutsDialog({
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
      description="Ctrl replaces ⌘ on Windows and Linux."
      className="max-w-3xl"
    >
      <div className="grid gap-x-10 gap-y-6 sm:grid-cols-2">
        {GROUPS.map((group) => (
          <section key={group.title}>
            <h3 className="mb-2 text-xs font-semibold text-faint">{group.title}</h3>
            <ul className="space-y-1.5">
              {group.rows.map(([label, keys]) => (
                <li key={label} className="flex items-center justify-between gap-4 text-sm">
                  <span>{label}</span>
                  <span className="flex shrink-0 items-center gap-1">
                    {keys.map((k) => (
                      <Kbd key={k}>{k}</Kbd>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Modal>
  );
}
