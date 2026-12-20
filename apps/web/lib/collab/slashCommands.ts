export interface SlashCommandItem {
  id: string;
  label: string;
  description: string;
  keywords: string[];
}

export const SLASH_COMMANDS: SlashCommandItem[] = [
  {
    id: 'heading1',
    label: 'Heading 1',
    description: 'Large section heading (#)',
    keywords: ['h1', 'title', 'heading'],
  },
  {
    id: 'heading2',
    label: 'Heading 2',
    description: 'Medium section heading (##)',
    keywords: ['h2', 'subtitle', 'heading'],
  },
  {
    id: 'heading3',
    label: 'Heading 3',
    description: 'Small section heading (###)',
    keywords: ['h3', 'heading'],
  },
  {
    id: 'bulletList',
    label: 'Bullet list',
    description: 'Unordered list (-)',
    keywords: ['ul', 'bullets', 'list'],
  },
  {
    id: 'orderedList',
    label: 'Numbered list',
    description: 'Ordered list (1.)',
    keywords: ['ol', 'numbers', 'list'],
  },
  {
    id: 'taskList',
    label: 'Todo list',
    description: 'Checkable task items ([])',
    keywords: ['todo', 'checkbox', 'task'],
  },
  {
    id: 'blockquote',
    label: 'Quote',
    description: 'Blockquote (>)',
    keywords: ['quote', 'blockquote'],
  },
  {
    id: 'codeBlock',
    label: 'Code block',
    description: 'Fenced code with language selector (```)',
    keywords: ['code', 'snippet', 'pre'],
  },
  {
    id: 'callout',
    label: 'Callout',
    description: 'Highlighted info callout box',
    keywords: ['callout', 'note', 'info', 'banner'],
  },
  {
    id: 'calloutWarn',
    label: 'Warning callout',
    description: 'Highlighted warning box',
    keywords: ['warning', 'warn', 'alert', 'callout'],
  },
  {
    id: 'calloutSuccess',
    label: 'Success callout',
    description: 'Highlighted tip or success box',
    keywords: ['success', 'tip', 'done', 'callout'],
  },
  {
    id: 'calloutDanger',
    label: 'Danger callout',
    description: 'Highlighted error or danger box',
    keywords: ['danger', 'error', 'caution', 'callout'],
  },
  {
    id: 'divider',
    label: 'Divider',
    description: 'Horizontal rule (---)',
    keywords: ['hr', 'line', 'divider', 'separator'],
  },
  {
    id: 'table',
    label: 'Table',
    description: 'Insert a 3x3 table with header row',
    keywords: ['table', 'grid', 'rows', 'columns'],
  },
  {
    id: 'image',
    label: 'Image',
    description: 'Upload an image (PNG, JPEG, WebP, GIF)',
    keywords: ['image', 'img', 'photo', 'upload'],
  },
  {
    id: 'clearFormatting',
    label: 'Clear formatting',
    description: 'Strip bold, italic, links, and inline styles',
    keywords: ['clear', 'reset', 'plain', 'format'],
  },
  {
    id: 'deleteBlock',
    label: 'Delete block',
    description: 'Remove the current block or element',
    keywords: ['delete', 'remove', 'trash', 'clear'],
  },
];

function fuzzyScore(text: string, query: string): number {
  const target = text.toLowerCase();
  const q = query.toLowerCase().trim();
  if (!q) return 1;
  if (target.startsWith(q)) return 3;
  if (target.includes(q)) return 2;

  let qi = 0;
  for (let i = 0; i < target.length && qi < q.length; i += 1) {
    if (target[i] === q[qi]) {
      qi += 1;
    }
  }
  return qi === q.length ? 1 : 0;
}

export function filterSlashCommands(
  query: string,
  commands: SlashCommandItem[] = SLASH_COMMANDS,
): SlashCommandItem[] {
  const trimmed = query.trim();
  if (!trimmed) return commands;

  return commands
    .map((cmd) => {
      const candidates = [cmd.label, cmd.description, ...cmd.keywords];
      const best = Math.max(...candidates.map((c) => fuzzyScore(c, trimmed)));
      return { cmd, score: best };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((item) => item.cmd);
}
