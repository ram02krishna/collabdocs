'use client';

import { useEditorState, type Editor } from '@tiptap/react';
import {
  AlertCircle,
  Baseline,
  Bold,
  Check,
  CheckSquare,
  ChevronDown,
  Code,
  Code2,
  CopyPlus,
  Heading1,
  Heading2,
  Heading3,
  Image as ImageIcon,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  MoreHorizontal,
  Plus,
  Quote,
  Redo,
  RemoveFormatting,
  Strikethrough,
  Table as TableIcon,
  Trash2,
  Type,
  Underline,
  Undo,
} from 'lucide-react';
import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { NOTION_COLORS } from '@/lib/collab/extensions/notionMarks';
import { isAllowedLinkUri } from '@/lib/collab/sanitize';
import {
  Button,
  Input,
  Menu,
  MenuContent,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  MenuTrigger,
  Modal,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Tip,
} from './ui';

interface ToolbarButtonProps {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}

function ToolbarButton({ label, active, disabled, onClick, children }: ToolbarButtonProps) {
  return (
    <Tip label={label} side="bottom">
      <button
        type="button"
        aria-label={label}
        aria-pressed={active}
        disabled={disabled}
        // Keep the editor selection: clicking a button must not blur the editor.
        onMouseDown={(e) => e.preventDefault()}
        onClick={onClick}
        className={cn(
          'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-sm transition-[background,color] duration-150 disabled:pointer-events-none disabled:opacity-35',
          active ? 'bg-brand-soft text-brand-ink' : 'text-muted hover:bg-subtle hover:text-fg',
        )}
      >
        {children}
      </button>
    </Tip>
  );
}

const Divider = () => <div className="mx-1 h-4 w-px shrink-0 bg-line" aria-hidden />;

const CALLOUT_TONES = [
  { tone: 'info', label: 'Info', dot: 'bg-brand' },
  { tone: 'warn', label: 'Warning', dot: 'bg-warn' },
  { tone: 'success', label: 'Success', dot: 'bg-success' },
  { tone: 'danger', label: 'Danger', dot: 'bg-danger' },
] as const;

export function EditorToolbar({
  editor,
  readOnly,
  onUploadImageClick,
}: {
  editor: Editor | null;
  readOnly: boolean;
  onUploadImageClick?: () => void;
}) {
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);
  const [colorOpen, setColorOpen] = useState(false);
  const savedSelectionRef = useRef<{ from: number; to: number } | null>(null);

  // TipTap v3 no longer re-renders on every transaction; subscribe to exactly what we show.
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) =>
      e
        ? {
            bold: e.isActive('bold'),
            italic: e.isActive('italic'),
            underline: e.isActive('underline'),
            strike: e.isActive('strike'),
            code: e.isActive('code'),
            link: e.isActive('link'),
            textColor: (e.getAttributes('textColor').color as string | undefined) ?? '',
            bgColor: (e.getAttributes('highlightColor').color as string | undefined) ?? '',
            h1: e.isActive('heading', { level: 1 }),
            h2: e.isActive('heading', { level: 2 }),
            h3: e.isActive('heading', { level: 3 }),
            bulletList: e.isActive('bulletList'),
            orderedList: e.isActive('orderedList'),
            taskList: e.isActive('taskList'),
            codeBlock: e.isActive('codeBlock'),
            blockquote: e.isActive('blockquote'),
            callout: e.isActive('callout'),
            calloutTone: (e.getAttributes('callout').tone as string | undefined) ?? 'info',
            table: e.isActive('table'),
            hasSelection: !e.state.selection.empty,
            canUndo: e.can().undo(),
            canRedo: e.can().redo(),
          }
        : null,
  });

  if (!editor || !s) return null;

  function openLinkDialog() {
    if (!editor) return;
    setLinkUrl((editor.getAttributes('link').href as string | undefined) ?? '');
    setLinkError(null);
    setLinkOpen(true);
  }

  function submitLink(e: FormEvent) {
    e.preventDefault();
    if (!editor) return;
    const url = linkUrl.trim();
    if (!url) {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
      setLinkOpen(false);
      return;
    }
    const href = /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`;
    if (!isAllowedLinkUri(href)) {
      setLinkError('Only http, https and mailto links are allowed.');
      return;
    }
    editor.chain().focus().extendMarkRange('link').setLink({ href }).run();
    setLinkOpen(false);
  }

  const run = () => editor.chain().focus();

  const currentBlock = s.h1
    ? { label: 'Heading 1', short: 'H1', icon: <Heading1 className="h-3.5 w-3.5" /> }
    : s.h2
      ? { label: 'Heading 2', short: 'H2', icon: <Heading2 className="h-3.5 w-3.5" /> }
      : s.h3
        ? { label: 'Heading 3', short: 'H3', icon: <Heading3 className="h-3.5 w-3.5" /> }
        : s.bulletList
          ? { label: 'Bullet list', short: 'Bullet', icon: <List className="h-3.5 w-3.5" /> }
          : s.orderedList
            ? {
                label: 'Numbered list',
                short: 'Numbered',
                icon: <ListOrdered className="h-3.5 w-3.5" />,
              }
            : s.taskList
              ? {
                  label: 'To-do list',
                  short: 'To-do',
                  icon: <CheckSquare className="h-3.5 w-3.5" />,
                }
              : s.blockquote
                ? { label: 'Quote', short: 'Quote', icon: <Quote className="h-3.5 w-3.5" /> }
                : s.codeBlock
                  ? { label: 'Code block', short: 'Code', icon: <Code2 className="h-3.5 w-3.5" /> }
                  : { label: 'Text', short: 'Text', icon: <Type className="h-3.5 w-3.5" /> };

  const turnIntoGroups: Array<{
    title: string;
    items: Array<{
      id: string;
      label: string;
      active: boolean;
      icon: ReactNode;
      run: () => void;
    }>;
  }> = [
    {
      title: 'Basic blocks',
      items: [
        {
          id: 'text',
          label: 'Text',
          active: currentBlock.label === 'Text',
          icon: <Type className="h-4 w-4" />,
          run: () => run().setParagraph().run(),
        },
        {
          id: 'h1',
          label: 'Heading 1',
          active: s.h1,
          icon: <Heading1 className="h-4 w-4" />,
          run: () => run().setHeading({ level: 1 }).run(),
        },
        {
          id: 'h2',
          label: 'Heading 2',
          active: s.h2,
          icon: <Heading2 className="h-4 w-4" />,
          run: () => run().setHeading({ level: 2 }).run(),
        },
        {
          id: 'h3',
          label: 'Heading 3',
          active: s.h3,
          icon: <Heading3 className="h-4 w-4" />,
          run: () => run().setHeading({ level: 3 }).run(),
        },
      ],
    },
    {
      title: 'Lists & blocks',
      items: [
        {
          id: 'bullet',
          label: 'Bullet list',
          active: s.bulletList,
          icon: <List className="h-4 w-4" />,
          run: () => run().toggleBulletList().run(),
        },
        {
          id: 'ordered',
          label: 'Numbered list',
          active: s.orderedList,
          icon: <ListOrdered className="h-4 w-4" />,
          run: () => run().toggleOrderedList().run(),
        },
        {
          id: 'todo',
          label: 'To-do list',
          active: s.taskList,
          icon: <CheckSquare className="h-4 w-4" />,
          run: () => run().toggleTaskList().run(),
        },
        {
          id: 'quote',
          label: 'Quote',
          active: s.blockquote,
          icon: <Quote className="h-4 w-4" />,
          run: () => run().toggleBlockquote().run(),
        },
        {
          id: 'code',
          label: 'Code block',
          active: s.codeBlock,
          icon: <Code2 className="h-4 w-4" />,
          run: () => run().toggleCodeBlock().run(),
        },
      ],
    },
  ];

  function duplicateCurrentBlock() {
    if (!editor) return;
    const { $from } = editor.state.selection;
    if ($from.depth < 1) return;
    const node = $from.node(1);
    const insertPos = $from.after(1);
    const tr = editor.state.tr.insert(
      insertPos,
      node.type.create(node.attrs, node.content, node.marks),
    );
    editor.view.dispatch(tr);
    editor.commands.focus();
  }

  function deleteCurrentBlock() {
    if (!editor) return;
    const { $from } = editor.state.selection;
    if ($from.depth >= 1) {
      const start = $from.before(1);
      const end = $from.after(1);
      editor.chain().focus().deleteRange({ from: start, to: end }).run();
    } else {
      run().deleteSelection().run();
    }
  }

  function applyTextColor(color: string) {
    if (!editor) return;
    const saved = savedSelectionRef.current;
    const chain = editor.chain().focus();
    if (saved) {
      chain.setTextSelection(saved);
    }
    if (!color) {
      chain.unsetMark('textColor').run();
    } else {
      chain.setMark('textColor', { color }).run();
    }
    setColorOpen(false);
  }

  function applyBackgroundColor(color: string) {
    if (!editor) return;
    const saved = savedSelectionRef.current;
    const chain = editor.chain().focus();
    if (saved) {
      chain.setTextSelection(saved);
    }
    if (!color) {
      chain.unsetMark('highlightColor').run();
    } else {
      chain.setMark('highlightColor', { color }).run();
    }
    setColorOpen(false);
  }

  return (
    <>
      <div className="pointer-events-none sticky top-0 z-20 flex flex-col items-center gap-2 px-3 pb-2 pt-3 sm:px-5">
        <div
          role="toolbar"
          aria-label="Formatting toolbar"
          className="pointer-events-auto flex min-w-0 max-w-full items-center gap-0.5 overflow-x-auto sm:flex-wrap sm:justify-center overscroll-x-contain rounded-xl border border-line/80 bg-surface/95 px-1.5 py-1 shadow-float backdrop-blur"
        >
          <ToolbarButton
            label="Undo"
            disabled={readOnly || !s.canUndo}
            onClick={() => run().undo().run()}
          >
            <Undo className="h-4 w-4" />
          </ToolbarButton>
          <ToolbarButton
            label="Redo"
            disabled={readOnly || !s.canRedo}
            onClick={() => run().redo().run()}
          >
            <Redo className="h-4 w-4" />
          </ToolbarButton>

          <Divider />

          <Menu>
            <MenuTrigger asChild>
              <button
                type="button"
                disabled={readOnly}
                aria-label="Turn into block type"
                onMouseDown={(e) => e.preventDefault()}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-fg transition hover:bg-subtle disabled:pointer-events-none disabled:opacity-35"
              >
                <span className="text-muted">{currentBlock.icon}</span>
                <span className="whitespace-nowrap">{currentBlock.short}</span>
                <ChevronDown className="h-3.5 w-3.5 text-muted" />
              </button>
            </MenuTrigger>
            <MenuContent align="start" className="min-w-[200px]">
              {turnIntoGroups.map((group, groupIndex) => (
                <div key={group.title}>
                  {groupIndex > 0 ? <MenuSeparator /> : null}
                  <MenuLabel>{group.title}</MenuLabel>
                  {group.items.map((item) => (
                    <MenuItem
                      key={item.id}
                      icon={item.icon}
                      onSelect={item.run}
                      className={cn(item.active && 'bg-brand-soft/60 font-medium text-brand-ink')}
                    >
                      <span className="flex w-full items-center justify-between gap-2">
                        <span>{item.label}</span>
                        {item.active ? <Check className="h-3.5 w-3.5 text-brand-ink" /> : null}
                      </span>
                    </MenuItem>
                  ))}
                </div>
              ))}
            </MenuContent>
          </Menu>

          <Divider />

          <ToolbarButton
            label="Bold"
            active={s.bold}
            disabled={readOnly}
            onClick={() => run().toggleBold().run()}
          >
            <Bold className="h-4 w-4" />
          </ToolbarButton>
          <ToolbarButton
            label="Italic"
            active={s.italic}
            disabled={readOnly}
            onClick={() => run().toggleItalic().run()}
          >
            <Italic className="h-4 w-4" />
          </ToolbarButton>
          <ToolbarButton
            label="Underline"
            active={s.underline}
            disabled={readOnly}
            onClick={() => run().toggleMark('underline').run()}
          >
            <Underline className="h-4 w-4" />
          </ToolbarButton>
          <ToolbarButton
            label="Strikethrough"
            active={s.strike}
            disabled={readOnly}
            onClick={() => run().toggleStrike().run()}
          >
            <Strikethrough className="h-4 w-4" />
          </ToolbarButton>
          <Popover
            open={colorOpen}
            onOpenChange={(nextOpen) => {
              if (nextOpen && editor) {
                const { from, to } = editor.state.selection;
                savedSelectionRef.current = { from, to };
              }
              setColorOpen(nextOpen);
            }}
          >
            <Tip label="Text & background color" side="bottom">
              <PopoverTrigger asChild>
                <button
                  type="button"
                  aria-label="Text & background color"
                  disabled={readOnly}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    if (editor) {
                      const { from, to } = editor.state.selection;
                      savedSelectionRef.current = { from, to };
                    }
                  }}
                  className={cn(
                    'relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-sm transition hover:bg-subtle disabled:pointer-events-none disabled:opacity-35',
                    !s.textColor && !s.bgColor ? 'text-muted hover:text-fg' : 'text-fg',
                  )}
                  style={s.bgColor ? { backgroundColor: s.bgColor } : undefined}
                >
                  <Baseline
                    className="h-4 w-4"
                    style={s.textColor ? { color: s.textColor } : undefined}
                  />
                  {s.textColor ? (
                    <span
                      aria-hidden
                      className="absolute bottom-1 left-2 right-2 h-0.5 rounded-full"
                      style={{ backgroundColor: s.textColor }}
                    />
                  ) : null}
                </button>
              </PopoverTrigger>
            </Tip>
            <PopoverContent
              align="center"
              className="w-[260px] p-3"
              onOpenAutoFocus={(e) => e.preventDefault()}
              onCloseAutoFocus={(e) => e.preventDefault()}
            >
              <div className="space-y-3">
                <div>
                  <div className="mb-1.5 px-1 text-xs font-semibold uppercase tracking-wide text-faint">
                    Text color
                  </div>
                  <div className="grid grid-cols-5 gap-1">
                    {NOTION_COLORS.map((c) => {
                      const active = c.id === 'default' ? !s.textColor : s.textColor === c.text;
                      return (
                        <button
                          key={`text-${c.id}`}
                          type="button"
                          title={`${c.label} text`}
                          aria-label={`${c.label} text`}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => applyTextColor(c.text)}
                          className={cn(
                            'flex h-8 w-full items-center justify-center rounded-lg border text-sm font-semibold transition',
                            active
                              ? 'border-brand bg-brand-soft/60 ring-1 ring-brand/30'
                              : 'border-line hover:bg-subtle',
                          )}
                          style={c.text ? { color: c.text } : undefined}
                        >
                          A
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div>
                  <div className="mb-1.5 px-1 text-xs font-semibold uppercase tracking-wide text-faint">
                    Background color
                  </div>
                  <div className="grid grid-cols-5 gap-1">
                    {NOTION_COLORS.map((c) => {
                      const active = c.id === 'default' ? !s.bgColor : s.bgColor === c.bg;
                      return (
                        <button
                          key={`bg-${c.id}`}
                          type="button"
                          title={`${c.label} background`}
                          aria-label={`${c.label} background`}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => applyBackgroundColor(c.bg)}
                          className={cn(
                            'flex h-8 w-full items-center justify-center rounded-lg border text-xs font-medium transition',
                            active
                              ? 'border-brand ring-1 ring-brand/30'
                              : 'border-line hover:border-line-strong',
                          )}
                          style={c.bg ? { backgroundColor: c.bg } : undefined}
                        >
                          {c.id === 'default' ? '×' : ''}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </PopoverContent>
          </Popover>
          <ToolbarButton
            label="Inline code"
            active={s.code}
            disabled={readOnly}
            onClick={() => run().toggleCode().run()}
          >
            <Code className="h-4 w-4" />
          </ToolbarButton>
          <ToolbarButton
            label="Link"
            active={s.link}
            disabled={readOnly || (!s.hasSelection && !s.link)}
            onClick={openLinkDialog}
          >
            <Link2 className="h-4 w-4" />
          </ToolbarButton>

          <Divider />

          <Menu>
            <MenuTrigger asChild>
              <button
                type="button"
                disabled={readOnly}
                aria-label="Insert block"
                onMouseDown={(e) => e.preventDefault()}
                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg px-2 text-xs font-medium text-fg transition hover:bg-subtle disabled:pointer-events-none disabled:opacity-35"
              >
                <Plus className="h-3.5 w-3.5 text-muted" />
                <span className="hidden whitespace-nowrap sm:inline">Insert</span>
                <ChevronDown className="h-3.5 w-3.5 text-muted" />
              </button>
            </MenuTrigger>
            <MenuContent align="end" className="min-w-[190px]">
              <MenuLabel>Insert</MenuLabel>
              <MenuItem
                icon={<AlertCircle className="h-4 w-4" />}
                onSelect={() =>
                  run()
                    .insertContent({
                      type: 'callout',
                      attrs: { tone: 'info' },
                      content: [{ type: 'paragraph' }],
                    })
                    .run()
                }
              >
                Callout
              </MenuItem>
              <MenuItem
                icon={<Code2 className="h-4 w-4" />}
                onSelect={() => run().toggleCodeBlock().run()}
              >
                Code block
              </MenuItem>
              <MenuItem
                icon={<Quote className="h-4 w-4" />}
                onSelect={() => run().toggleBlockquote().run()}
              >
                Quote
              </MenuItem>
              <MenuItem
                icon={<Minus className="h-4 w-4" />}
                onSelect={() => run().setHorizontalRule().run()}
              >
                Divider
              </MenuItem>
              <MenuItem
                icon={<TableIcon className="h-4 w-4" />}
                onSelect={() => run().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
              >
                Table
              </MenuItem>
              {onUploadImageClick ? (
                <>
                  <MenuSeparator />
                  <MenuItem icon={<ImageIcon className="h-4 w-4" />} onSelect={onUploadImageClick}>
                    Image
                  </MenuItem>
                </>
              ) : null}
            </MenuContent>
          </Menu>

          <Menu>
            <Tip label="More block actions" side="bottom">
              <MenuTrigger asChild>
                <button
                  type="button"
                  disabled={readOnly}
                  aria-label="More block actions"
                  onMouseDown={(e) => e.preventDefault()}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted transition hover:bg-subtle hover:text-fg disabled:pointer-events-none disabled:opacity-35"
                >
                  <MoreHorizontal className="h-4 w-4" />
                </button>
              </MenuTrigger>
            </Tip>
            <MenuContent align="end" className="min-w-[190px]">
              <MenuItem icon={<CopyPlus className="h-4 w-4" />} onSelect={duplicateCurrentBlock}>
                Duplicate block
              </MenuItem>
              <MenuItem
                icon={<RemoveFormatting className="h-4 w-4" />}
                onSelect={() => run().unsetAllMarks().clearNodes().run()}
              >
                Clear formatting
              </MenuItem>
              <MenuSeparator />
              <MenuItem
                icon={<Trash2 className="h-4 w-4" />}
                tone="danger"
                onSelect={deleteCurrentBlock}
              >
                Delete block
              </MenuItem>
            </MenuContent>
          </Menu>
        </div>

        {s.callout && !readOnly ? (
          <div
            role="group"
            aria-label="Callout style"
            className="pointer-events-auto flex min-w-0 max-w-full items-center gap-1 overflow-x-auto overscroll-x-contain rounded-xl border border-line/80 bg-surface/95 px-2 py-1 shadow-sm backdrop-blur"
          >
            <span className="mr-1 text-xs font-medium text-muted">Callout</span>
            {CALLOUT_TONES.map(({ tone, label, dot }) => (
              <button
                key={tone}
                type="button"
                title={label}
                aria-label={`${label} callout`}
                aria-pressed={s.calloutTone === tone}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => editor.chain().focus().updateAttributes('callout', { tone }).run()}
                className={cn(
                  'flex h-6 w-6 items-center justify-center rounded-full border transition',
                  s.calloutTone === tone
                    ? 'border-brand ring-2 ring-brand/20'
                    : 'border-transparent hover:border-line-strong',
                )}
              >
                <span className={cn('h-3 w-3 rounded-full', dot)} />
              </button>
            ))}
            <Divider />
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                const { $from } = editor.state.selection;
                for (let d = $from.depth; d >= 1; d -= 1) {
                  if ($from.node(d).type.name === 'callout') {
                    editor
                      .chain()
                      .focus()
                      .deleteRange({ from: $from.before(d), to: $from.after(d) })
                      .run();
                    return;
                  }
                }
              }}
              className="rounded-lg bg-danger-soft px-2 py-1 text-xs font-medium text-danger transition hover:brightness-95"
            >
              Delete
            </button>
          </div>
        ) : null}

        {s.table && !readOnly ? (
          <div
            role="group"
            aria-label="Table actions"
            className="pointer-events-auto flex min-w-0 max-w-full items-center gap-1 overflow-x-auto overscroll-x-contain rounded-xl border border-line/80 bg-surface/95 px-2 py-1 text-xs shadow-sm backdrop-blur"
          >
            <span className="mr-1 text-xs font-medium text-muted">Table</span>
            {[
              ['+Row', () => run().addRowAfter().run()],
              ['−Row', () => run().deleteRow().run()],
              ['+Col', () => run().addColumnAfter().run()],
              ['−Col', () => run().deleteColumn().run()],
            ].map(([label, action]) => (
              <button
                key={label as string}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={action as () => void}
                className="rounded-lg bg-subtle px-2 py-1 font-medium text-muted transition hover:bg-hover hover:text-fg"
              >
                {label as string}
              </button>
            ))}
            <Divider />
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => run().deleteTable().run()}
              className="rounded-lg bg-danger-soft px-2 py-1 font-medium text-danger transition hover:brightness-95"
            >
              Delete table
            </button>
          </div>
        ) : null}
      </div>

      <Modal
        open={linkOpen}
        onOpenChange={setLinkOpen}
        title="Edit link"
        description="Leave empty to remove the link."
      >
        <form onSubmit={submitLink} className="space-y-3">
          <Input
            autoFocus
            value={linkUrl}
            onChange={(e) => {
              setLinkUrl(e.target.value);
              setLinkError(null);
            }}
            placeholder="https://example.com"
            aria-label="Link URL"
          />
          {linkError ? (
            <p role="alert" className="text-xs text-danger">
              {linkError}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button onClick={() => setLinkOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary">
              Apply
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
