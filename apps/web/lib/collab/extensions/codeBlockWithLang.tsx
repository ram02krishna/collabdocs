'use client';

import CodeBlock from '@tiptap/extension-code-block';
import {
  NodeViewContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type NodeViewProps,
} from '@tiptap/react';

const CODE_LANGUAGES = [
  'plaintext',
  'typescript',
  'javascript',
  'python',
  'sql',
  'bash',
  'json',
] as const;

function CodeBlockNodeView({ node, updateAttributes, editor }: NodeViewProps) {
  const language = (node.attrs.language as string | undefined) || 'plaintext';
  const editable = editor.isEditable;

  return (
    <NodeViewWrapper className="relative my-3">
      <div className="absolute right-2 top-2 z-10">
        <select
          aria-label="Code language"
          disabled={!editable}
          value={language}
          onChange={(e) => updateAttributes({ language: e.target.value })}
          className="rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-xs text-slate-200 focus:outline-none disabled:opacity-70"
        >
          {CODE_LANGUAGES.map((lang) => (
            <option key={lang} value={lang}>
              {lang}
            </option>
          ))}
        </select>
      </div>
      <pre className="overflow-x-auto rounded-lg bg-slate-900 p-4 pt-9 font-mono text-sm text-slate-100">
        <NodeViewContent<'code'> as="code" />
      </pre>
    </NodeViewWrapper>
  );
}

export const CodeBlockWithLang = CodeBlock.extend({
  addNodeView() {
    return ReactNodeViewRenderer(CodeBlockNodeView);
  },
});
