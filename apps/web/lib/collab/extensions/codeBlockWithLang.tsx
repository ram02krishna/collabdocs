'use client';

import CodeBlock from '@tiptap/extension-code-block';
import { TextSelection } from '@tiptap/pm/state';
import {
  NodeViewContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type NodeViewProps,
} from '@tiptap/react';
import { AlignLeft, Check, Copy, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Select, type SelectOption } from '@/components/ui';
import { createCodeHighlightPlugin, formatCodeBlock } from './codeHighlight';

export const CODE_LANGUAGE_OPTIONS: readonly SelectOption<string>[] = [
  { value: 'plaintext', label: 'Plain text' },
  { value: 'c', label: 'C' },
  { value: 'cpp', label: 'C++' },
  { value: 'csharp', label: 'C#' },
  { value: 'css', label: 'CSS' },
  { value: 'dart', label: 'Dart' },
  { value: 'dockerfile', label: 'Dockerfile' },
  { value: 'elixir', label: 'Elixir' },
  { value: 'go', label: 'Go' },
  { value: 'graphql', label: 'GraphQL' },
  { value: 'html', label: 'HTML' },
  { value: 'java', label: 'Java' },
  { value: 'javascript', label: 'JavaScript' },
  { value: 'json', label: 'JSON' },
  { value: 'kotlin', label: 'Kotlin' },
  { value: 'lua', label: 'Lua' },
  { value: 'markdown', label: 'Markdown' },
  { value: 'objectivec', label: 'Objective-C' },
  { value: 'php', label: 'PHP' },
  { value: 'powershell', label: 'PowerShell' },
  { value: 'python', label: 'Python' },
  { value: 'r', label: 'R' },
  { value: 'ruby', label: 'Ruby' },
  { value: 'rust', label: 'Rust' },
  { value: 'scala', label: 'Scala' },
  { value: 'bash', label: 'Shell / Bash' },
  { value: 'sql', label: 'SQL' },
  { value: 'swift', label: 'Swift' },
  { value: 'toml', label: 'TOML' },
  { value: 'typescript', label: 'TypeScript' },
  { value: 'xml', label: 'XML' },
  { value: 'yaml', label: 'YAML' },
];

const INDENT = '  ';

function CodeBlockNodeView({ node, updateAttributes, deleteNode, editor, getPos }: NodeViewProps) {
  const language = (node.attrs.language as string | undefined) || 'plaintext';
  const editable = editor.isEditable;
  const [copied, setCopied] = useState(false);

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(node.textContent);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard unavailable
    }
  }

  function handleFormat() {
    if (!editable || typeof getPos !== 'function') return;
    const pos = getPos();
    if (typeof pos !== 'number') return;
    const current = node.textContent;
    const formatted = formatCodeBlock(current, language);
    if (formatted === current) return;

    const from = pos + 1;
    const to = pos + 1 + node.content.size;
    const tr = editor.state.tr.replaceWith(
      from,
      to,
      formatted.length > 0 ? editor.state.schema.text(formatted) : [],
    );
    editor.view.dispatch(tr);
    editor.commands.focus();
  }

  return (
    <NodeViewWrapper className="collab-code-block relative my-4 overflow-hidden rounded-xl border border-[#2d3247] bg-[#1e1e2e] shadow-sm">
      <div
        contentEditable={false}
        className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2d3247] bg-[#181825] px-2.5 py-1.5 sm:px-3"
      >
        <Select
          size="sm"
          align="start"
          label="Code language"
          disabled={!editable}
          value={language}
          onChange={(nextLang) => updateAttributes({ language: nextLang })}
          options={CODE_LANGUAGE_OPTIONS}
          className="h-7 min-w-[110px] border-[#313244] bg-[#1e1e2e] text-xs text-[#cdd6f4] hover:border-[#45475a] hover:bg-[#252536]"
          menuClassName="max-h-72 min-w-[175px] overflow-y-auto"
        />
        <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
          {editable ? (
            <button
              type="button"
              tabIndex={-1}
              aria-label="Format code"
              title="Format code"
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleFormat}
              className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium text-[#a6adc8] transition hover:bg-[#313244] hover:text-[#cdd6f4]"
            >
              <AlignLeft className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Format</span>
            </button>
          ) : null}
          <button
            type="button"
            tabIndex={-1}
            aria-label="Copy code"
            title="Copy code"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => void copyCode()}
            className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium text-[#a6adc8] transition hover:bg-[#313244] hover:text-[#cdd6f4]"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 animate-pop-in text-emerald-400" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            <span className="hidden sm:inline">{copied ? 'Copied' : 'Copy'}</span>
          </button>
          {editable ? (
            <button
              type="button"
              tabIndex={-1}
              aria-label="Delete code block"
              title="Delete code block"
              onMouseDown={(e) => e.preventDefault()}
              onClick={deleteNode}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#a6adc8] transition hover:bg-red-500/20 hover:text-red-300"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
      </div>
      <pre className="collab-code-pre m-0 overflow-x-auto rounded-none border-0 bg-[#1e1e2e] px-4 py-3.5 font-mono text-[13.5px] leading-[1.65] text-[#d4d4d4]">
        <NodeViewContent<'code'> as="code" spellCheck={false} />
      </pre>
    </NodeViewWrapper>
  );
}

export const CodeBlockWithLang = CodeBlock.extend({
  addNodeView() {
    return ReactNodeViewRenderer(CodeBlockNodeView);
  },

  addProseMirrorPlugins() {
    return [...(this.parent?.() ?? []), createCodeHighlightPlugin()];
  },

  addKeyboardShortcuts() {
    return {
      ...this.parent?.(),

      Tab: () => {
        if (!this.editor.isActive(this.name)) return false;

        const { state, view } = this.editor;
        const { selection } = state;
        const { $from, from, to, empty } = selection;

        if (empty) {
          view.dispatch(state.tr.insertText(INDENT, from, to));
          return true;
        }

        // Indent every selected line inside the code block.
        const blockStart = $from.start();
        const blockText = $from.parent.textContent;
        const relFrom = Math.max(0, from - blockStart);
        const relTo = Math.max(relFrom, to - blockStart);
        const lineStart = blockText.lastIndexOf('\n', relFrom - 1) + 1;
        const lineEndIdx = blockText.indexOf('\n', relTo);
        const lineEnd = lineEndIdx === -1 ? blockText.length : lineEndIdx;
        const slice = blockText.slice(lineStart, lineEnd);
        const lines = slice.split('\n');
        const indented = lines.map((line) => `${INDENT}${line}`).join('\n');

        const tr = state.tr.insertText(indented, blockStart + lineStart, blockStart + lineEnd);
        tr.setSelection(
          TextSelection.create(
            tr.doc,
            from + INDENT.length,
            to + INDENT.length * lines.length,
          ),
        );
        view.dispatch(tr);
        return true;
      },

      'Shift-Tab': () => {
        if (!this.editor.isActive(this.name)) return false;

        const { state, view } = this.editor;
        const { selection } = state;
        const { $from, from, to } = selection;

        const blockStart = $from.start();
        const blockText = $from.parent.textContent;
        const relFrom = Math.max(0, from - blockStart);
        const relTo = Math.max(relFrom, to - blockStart);
        const lineStart = blockText.lastIndexOf('\n', relFrom - 1) + 1;
        const lineEndIdx = blockText.indexOf('\n', relTo);
        const lineEnd = lineEndIdx === -1 ? blockText.length : lineEndIdx;
        const slice = blockText.slice(lineStart, lineEnd);
        const lines = slice.split('\n');

        let removedFirst = 0;
        let removedTotal = 0;
        const outdented = lines
          .map((line, i) => {
            const match = line.match(/^ {1,2}|\t/);
            if (!match) return line;
            const len = match[0].length;
            if (i === 0) removedFirst = len;
            removedTotal += len;
            return line.slice(len);
          })
          .join('\n');

        if (removedTotal === 0) return true;

        const tr = state.tr.insertText(outdented, blockStart + lineStart, blockStart + lineEnd);
        const newFrom = Math.max(blockStart + lineStart, from - removedFirst);
        const newTo = Math.max(newFrom, to - removedTotal);
        tr.setSelection(TextSelection.create(tr.doc, newFrom, newTo));
        view.dispatch(tr);
        return true;
      },

      Enter: () => {
        if (!this.editor.isActive(this.name)) return false;

        const { state, view } = this.editor;
        const { selection } = state;
        if (!selection.empty) return false;

        const { $from } = selection;
        const blockStart = $from.start();
        const textBefore = $from.parent.textContent.slice(0, $from.pos - blockStart);
        const lineStart = textBefore.lastIndexOf('\n') + 1;
        const currentLine = textBefore.slice(lineStart);
        const leadingIndent = currentLine.match(/^[ \t]*/)?.[0] ?? '';
        const shouldIncrease = /[{[(:]\s*$/.test(currentLine);
        const insert = `\n${leadingIndent}${shouldIncrease ? INDENT : ''}`;

        view.dispatch(state.tr.insertText(insert));
        return true;
      },
    };
  },
});
