'use client';

import { useEditorState, type Editor } from '@tiptap/react';
import {
  AlertCircle,
  Bold,
  CheckSquare,
  Code,
  Code2,
  Heading1,
  Heading2,
  Heading3,
  Image as ImageIcon,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Quote,
  Redo,
  Strikethrough,
  Table as TableIcon,
  Undo,
} from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { isAllowedLinkUri } from '@/lib/collab/sanitize';
import { Button, Input, Modal, Tip } from './ui';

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
          'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] text-sm transition-[background,color,transform] duration-150 active:scale-95 disabled:pointer-events-none disabled:opacity-35',
          active ? 'bg-brand-soft text-brand-ink' : 'text-muted hover:bg-subtle hover:text-fg',
        )}
      >
        {children}
      </button>
    </Tip>
  );
}

const Divider = () => <div className="mx-1.5 h-5 w-px shrink-0 bg-line" aria-hidden />;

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

  // TipTap v3 no longer re-renders on every transaction; subscribe to exactly what we show.
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) =>
      e
        ? {
            bold: e.isActive('bold'),
            italic: e.isActive('italic'),
            strike: e.isActive('strike'),
            code: e.isActive('code'),
            link: e.isActive('link'),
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

  return (
    <>
      <div className="pointer-events-none sticky top-0 z-20 flex justify-center px-3 pt-3 sm:px-5">
        <div
          role="toolbar"
          aria-label="Formatting toolbar"
          className="pointer-events-auto flex max-w-full items-center gap-0.5 overflow-x-auto rounded-2xl bg-surface/95 p-1 shadow-float backdrop-blur"
        >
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
            label="Strikethrough"
            active={s.strike}
            disabled={readOnly}
            onClick={() => run().toggleStrike().run()}
          >
            <Strikethrough className="h-4 w-4" />
          </ToolbarButton>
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

          <ToolbarButton
            label="Heading 1"
            active={s.h1}
            disabled={readOnly}
            onClick={() => run().toggleHeading({ level: 1 }).run()}
          >
            <Heading1 className="h-4 w-4" />
          </ToolbarButton>
          <ToolbarButton
            label="Heading 2"
            active={s.h2}
            disabled={readOnly}
            onClick={() => run().toggleHeading({ level: 2 }).run()}
          >
            <Heading2 className="h-4 w-4" />
          </ToolbarButton>
          <ToolbarButton
            label="Heading 3"
            active={s.h3}
            disabled={readOnly}
            onClick={() => run().toggleHeading({ level: 3 }).run()}
          >
            <Heading3 className="h-4 w-4" />
          </ToolbarButton>

          <Divider />

          <ToolbarButton
            label="Bullet list"
            active={s.bulletList}
            disabled={readOnly}
            onClick={() => run().toggleBulletList().run()}
          >
            <List className="h-4 w-4" />
          </ToolbarButton>
          <ToolbarButton
            label="Ordered list"
            active={s.orderedList}
            disabled={readOnly}
            onClick={() => run().toggleOrderedList().run()}
          >
            <ListOrdered className="h-4 w-4" />
          </ToolbarButton>
          <ToolbarButton
            label="Todo list"
            active={s.taskList}
            disabled={readOnly}
            onClick={() => run().toggleTaskList().run()}
          >
            <CheckSquare className="h-4 w-4" />
          </ToolbarButton>

          <Divider />

          <ToolbarButton
            label="Code block"
            active={s.codeBlock}
            disabled={readOnly}
            onClick={() => run().toggleCodeBlock().run()}
          >
            <Code2 className="h-4 w-4" />
          </ToolbarButton>
          <ToolbarButton
            label="Blockquote"
            active={s.blockquote}
            disabled={readOnly}
            onClick={() => run().toggleBlockquote().run()}
          >
            <Quote className="h-4 w-4" />
          </ToolbarButton>
          <ToolbarButton
            label="Callout"
            active={s.callout}
            disabled={readOnly}
            onClick={() =>
              run()
                .insertContent({
                  type: 'callout',
                  attrs: { tone: 'info' },
                  content: [{ type: 'paragraph' }],
                })
                .run()
            }
          >
            <AlertCircle className="h-4 w-4" />
          </ToolbarButton>
          <ToolbarButton
            label="Divider"
            disabled={readOnly}
            onClick={() => run().setHorizontalRule().run()}
          >
            <Minus className="h-4 w-4" />
          </ToolbarButton>
          <ToolbarButton
            label="Insert table"
            active={s.table}
            disabled={readOnly}
            onClick={() => run().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
          >
            <TableIcon className="h-4 w-4" />
          </ToolbarButton>
          {onUploadImageClick ? (
            <ToolbarButton label="Upload image" disabled={readOnly} onClick={onUploadImageClick}>
              <ImageIcon className="h-4 w-4" />
            </ToolbarButton>
          ) : null}

          {s.callout && !readOnly ? (
            <div
              className="ml-1.5 flex shrink-0 items-center gap-1 border-l border-line pl-2"
              role="group"
              aria-label="Callout style"
            >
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
            </div>
          ) : null}

          {s.table && !readOnly ? (
            <div className="ml-1.5 flex shrink-0 items-center gap-1 border-l border-line pl-2 text-xs">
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
                  className="rounded-lg bg-subtle px-2 py-1 font-semibold text-muted hover:bg-hover hover:text-fg"
                >
                  {label as string}
                </button>
              ))}
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => run().deleteTable().run()}
                className="rounded-lg bg-danger-soft px-2 py-1 font-semibold text-danger hover:brightness-95"
              >
                Delete table
              </button>
            </div>
          ) : null}

          <Divider />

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
        </div>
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
