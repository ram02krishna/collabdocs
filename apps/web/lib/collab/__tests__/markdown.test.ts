import { describe, expect, it } from 'vitest';
import {
  proseMirrorJsonToMarkdown,
  sanitizeMarkdownFilename,
  type ProseMirrorNodeJson,
} from '../markdown';

describe('proseMirrorJsonToMarkdown', () => {
  it('serializes headings, inline marks, lists, tasks, callouts, code, tables, divider, and images', () => {
    const doc: ProseMirrorNodeJson = {
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { level: 2 },
          content: [{ type: 'text', text: 'Overview' }],
        },
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Hello ' },
            { type: 'text', text: 'world', marks: [{ type: 'bold' }] },
            { type: 'text', text: ' and ' },
            {
              type: 'text',
              text: 'docs',
              marks: [{ type: 'link', attrs: { href: 'https://example.com' } }, { type: 'italic' }],
            },
            { type: 'text', text: ' ' },
            { type: 'text', text: 'sync()', marks: [{ type: 'code' }] },
          ],
        },
        {
          type: 'bulletList',
          content: [
            {
              type: 'listItem',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'First item' }] }],
            },
            {
              type: 'listItem',
              content: [
                { type: 'paragraph', content: [{ type: 'text', text: 'Parent' }] },
                {
                  type: 'orderedList',
                  attrs: { start: 3 },
                  content: [
                    {
                      type: 'listItem',
                      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Nested' }] }],
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          type: 'taskList',
          content: [
            {
              type: 'taskItem',
              attrs: { checked: true },
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Ship editor' }] }],
            },
            {
              type: 'taskItem',
              attrs: { checked: false },
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Run load test' }] }],
            },
          ],
        },
        {
          type: 'callout',
          attrs: { tone: 'info' },
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Important note' }] }],
        },
        {
          type: 'codeBlock',
          attrs: { language: 'typescript' },
          content: [{ type: 'text', text: 'const x = 1;' }],
        },
        {
          type: 'table',
          content: [
            {
              type: 'tableRow',
              content: [
                {
                  type: 'tableHeader',
                  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Role' }] }],
                },
                {
                  type: 'tableHeader',
                  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Write' }] }],
                },
              ],
            },
            {
              type: 'tableRow',
              content: [
                {
                  type: 'tableCell',
                  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'editor' }] }],
                },
                {
                  type: 'tableCell',
                  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'yes' }] }],
                },
              ],
            },
          ],
        },
        { type: 'horizontalRule' },
        {
          type: 'collabImage',
          attrs: { alt: 'diagram', objectKey: 'docs/123/img.png' },
        },
      ],
    };

    const md = proseMirrorJsonToMarkdown(doc, 'Architecture');
    expect(md).toBe(
      [
        '# Architecture',
        '',
        '## Overview',
        '',
        'Hello **world** and *[docs](https://example.com)* `sync()`',
        '',
        '- First item',
        '- Parent',
        '  3. Nested',
        '',
        '- [x] Ship editor',
        '- [ ] Run load test',
        '',
        '> [!NOTE]',
        '> Important note',
        '',
        '```typescript',
        'const x = 1;',
        '```',
        '',
        '| Role | Write |',
        '| --- | --- |',
        '| editor | yes |',
        '',
        '---',
        '',
        '![diagram](docs/123/img.png)',
        '',
      ].join('\n'),
    );
  });

  it('sanitizes filenames into safe .md names', () => {
    expect(sanitizeMarkdownFilename('Q1 Architecture / Design!')).toBe('q1-architecture-design.md');
    expect(sanitizeMarkdownFilename('   ')).toBe('document.md');
  });
});
