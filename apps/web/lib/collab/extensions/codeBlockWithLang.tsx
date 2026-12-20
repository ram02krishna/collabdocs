'use client';

import CodeBlock from '@tiptap/extension-code-block';
import {
  NodeViewContent,
  NodeViewWrapper,
  ReactNodeViewRenderer,
  type NodeViewProps,
} from '@tiptap/react';
import { Select, type SelectOption } from '@/components/ui';

const CODE_LANGUAGES = [
  'plaintext',
  'typescript',
  'javascript',
  'python',
  'sql',
  'bash',
  'json',
] as const;

const CODE_LANGUAGE_OPTIONS: readonly SelectOption<(typeof CODE_LANGUAGES)[number]>[] =
  CODE_LANGUAGES.map((lang) => ({ value: lang, label: lang }));

function CodeBlockNodeView({ node, updateAttributes, editor }: NodeViewProps) {
  const language = (node.attrs.language as string | undefined) || 'plaintext';
  const editable = editor.isEditable;

  return (
    <NodeViewWrapper className="relative my-3">
      <div className="absolute right-2 top-2 z-10">
        <Select
          size="sm"
          align="end"
          label="Code language"
          disabled={!editable}
          value={language}
          onChange={(nextLang) => updateAttributes({ language: nextLang })}
          options={CODE_LANGUAGE_OPTIONS}
          className="h-7 border-slate-700 bg-slate-800/90 text-slate-200 hover:border-slate-500 hover:bg-slate-800"
        />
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
