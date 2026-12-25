'use client';

import type { Editor } from '@tiptap/react';
import { useEffect, useRef, useState } from 'react';
import { ApiClientError, streamRewrite, type RewriteAction } from '@/lib/api';
import { Button, Modal } from './ui';

const ACTIONS: Array<[RewriteAction, string]> = [
  ['improve', 'Improve'],
  ['shorten', 'Shorten'],
  ['expand', 'Expand'],
  ['grammar', 'Fix grammar'],
  ['translate', 'Translate'],
  ['actions', 'Action items'],
];
const LANGUAGES = ['English', 'Hindi', 'Spanish', 'French', 'German'];
const MAX_CHARS = 5000;

/** Plain text as editor nodes, so model output is never parsed as HTML. */
const paragraphs = (value: string) =>
  value.split('\n').map((line) => ({
    type: 'paragraph',
    content: line ? [{ type: 'text', text: line }] : [],
  }));

export function WritingAssistant({
  docId,
  editor,
  onClose,
}: {
  docId: string;
  editor: Editor;
  onClose: () => void;
}) {
  // Remember what was selected when the dialog opened.
  const [selection] = useState(() => {
    const { from, to } = editor.state.selection;
    return { from, to, text: editor.state.doc.textBetween(from, to, '\n') };
  });
  const [language, setLanguage] = useState('Hindi');
  const [result, setResult] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const run = async (action: RewriteAction) => {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setResult('');
    setError('');
    setBusy(true);
    try {
      await streamRewrite(
        docId,
        { text: selection.text, action, language },
        setResult,
        controller.signal,
      );
    } catch (err) {
      if (controller.signal.aborted) return;
      setResult(''); // never offer half an answer
      setError(err instanceof ApiClientError ? err.message : 'The AI request failed');
    }
    if (abort.current === controller) setBusy(false);
  };

  const apply = (mode: 'replace' | 'below') => {
    const { from, to, text } = selection;
    const { doc } = editor.state;
    // Collaborators may have edited meanwhile; never overwrite different text.
    if (to > doc.content.size || doc.textBetween(from, to, '\n') !== text) {
      setError('The document changed. Close this, select the text again and retry.');
      return;
    }
    const value = result.trim();
    if (mode === 'below') {
      const end = doc.resolve(to);
      // After Ctrl+A the selection ends outside any block, so there is no block to step past.
      editor.commands.insertContentAt(end.depth ? end.after(1) : to, paragraphs(value));
    } else {
      editor.commands.insertContentAt(
        { from, to },
        value.includes('\n') || doc.resolve(from).depth === 0
          ? paragraphs(value)
          : { type: 'text', text: value },
      );
    }
    onClose();
  };

  const usable = selection.text.trim().length > 0 && selection.text.length <= MAX_CHARS;
  const ready = !busy && result.trim().length > 0;

  return (
    <Modal
      open
      onOpenChange={(next) => !next && onClose()}
      title="CollabDocs AI writing assistant"
      description="CollabDocs AI works on the text you selected. Replacing it removes its formatting."
    >
      {!usable ? (
        <p className="mt-4 text-sm">
          Select some text first (up to {MAX_CHARS.toLocaleString()} characters), then open this
          again.
        </p>
      ) : (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {ACTIONS.map(([action, label]) => (
              <Button key={action} disabled={busy} onClick={() => void run(action)}>
                {label}
              </Button>
            ))}
            <select
              aria-label="Translation language"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="h-9 rounded-lg border border-line-strong bg-surface px-2 text-sm"
            >
              {LANGUAGES.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </div>
          <div
            aria-live="polite"
            className="mt-4 max-h-64 overflow-y-auto whitespace-pre-wrap text-sm leading-relaxed"
          >
            {result || (busy ? 'Writing…' : '')}
          </div>
          {error ? <p className="mt-2 text-sm text-danger">{error}</p> : null}
          <div className="mt-4 flex justify-end gap-2">
            <Button disabled={!ready} onClick={() => apply('below')}>
              Insert below
            </Button>
            <Button variant="primary" disabled={!ready} onClick={() => apply('replace')}>
              Replace
            </Button>
          </div>
        </>
      )}
    </Modal>
  );
}
