export interface ProseMirrorMarkJson {
  type: string;
  attrs?: Record<string, unknown>;
}

export interface ProseMirrorNodeJson {
  type: string;
  attrs?: Record<string, unknown>;
  content?: ProseMirrorNodeJson[];
  marks?: ProseMirrorMarkJson[];
  text?: string;
}

function serializeInline(nodes: ProseMirrorNodeJson[] = []): string {
  return nodes
    .map((node) => {
      if (node.type === 'hardBreak') {
        return '  \n';
      }
      if (node.type !== 'text') {
        return serializeBlock(node, 0);
      }

      const rawText = node.text ?? '';
      const marks = node.marks ?? [];
      if (marks.length === 0) {
        return rawText;
      }

      const hasCode = marks.some((m) => m.type === 'code');
      let out = hasCode
        ? rawText.includes('`')
          ? `\`\` ${rawText} \`\``
          : `\`${rawText}\``
        : rawText;

      for (const mark of marks) {
        if (mark.type === 'code') continue;
        if (mark.type === 'bold') {
          out = `**${out}**`;
        } else if (mark.type === 'italic') {
          out = `*${out}*`;
        } else if (mark.type === 'strike') {
          out = `~~${out}~~`;
        } else if (mark.type === 'link') {
          const href = typeof mark.attrs?.href === 'string' ? mark.attrs.href : '';
          out = href ? `[${out}](${href})` : out;
        }
      }
      return out;
    })
    .join('');
}

function serializeList(
  items: ProseMirrorNodeJson[],
  ordered: boolean,
  startNum: number,
  depth: number,
): string {
  const indent = '  '.repeat(depth);
  return items
    .map((item, idx) => {
      const marker = ordered
        ? `${startNum + idx}.`
        : item.type === 'taskItem'
          ? item.attrs?.checked
            ? '- [x]'
            : '- [ ]'
          : '-';

      const children = item.content ?? [];
      const lines: string[] = [];

      children.forEach((child, childIdx) => {
        if (
          child.type === 'bulletList' ||
          child.type === 'orderedList' ||
          child.type === 'taskList'
        ) {
          lines.push(serializeBlock(child, depth + 1));
        } else {
          const text = serializeBlock(child, depth);
          if (childIdx === 0) {
            lines.push(`${indent}${marker} ${text}`);
          } else if (text.length > 0) {
            lines.push(`${indent}  ${text}`);
          }
        }
      });

      if (lines.length === 0) {
        lines.push(`${indent}${marker}`);
      }
      return lines.join('\n');
    })
    .join('\n');
}

function serializeTable(rows: ProseMirrorNodeJson[]): string {
  if (rows.length === 0) return '';

  const matrix = rows.map((row) =>
    (row.content ?? []).map((cell) => {
      const cellText = (cell.content ?? [])
        .map((child) => serializeBlock(child, 0))
        .join(' ')
        .replaceAll('|', '\\|')
        .replaceAll('\n', ' ')
        .trim();
      return cellText;
    }),
  );

  const colCount = Math.max(...matrix.map((r) => r.length), 1);
  const padRow = (cells: string[]) => {
    const padded = Array.from({ length: colCount }, (_, i) => cells[i] ?? '');
    return `| ${padded.join(' | ')} |`;
  };

  const headerLine = padRow(matrix[0] ?? []);
  const sepLine = `| ${Array.from({ length: colCount }, () => '---').join(' | ')} |`;
  const bodyLines = matrix.slice(1).map((r) => padRow(r));
  return [headerLine, sepLine, ...bodyLines].join('\n');
}

function serializeBlock(node: ProseMirrorNodeJson, depth: number): string {
  switch (node.type) {
    case 'doc':
      return (node.content ?? [])
        .map((child) => serializeBlock(child, depth))
        .filter((part) => part.length > 0)
        .join('\n\n');

    case 'paragraph':
      return serializeInline(node.content);

    case 'heading': {
      const rawLevel = typeof node.attrs?.level === 'number' ? node.attrs.level : 1;
      const level = Math.min(Math.max(rawLevel, 1), 6);
      return `${'#'.repeat(level)} ${serializeInline(node.content)}`;
    }

    case 'codeBlock': {
      const lang = typeof node.attrs?.language === 'string' ? node.attrs.language : '';
      const code = (node.content ?? []).map((c) => c.text ?? '').join('');
      const normalizedLang = lang === 'plaintext' ? '' : lang;
      return `\`\`\`${normalizedLang}\n${code}\n\`\`\``;
    }

    case 'blockquote': {
      const inner = (node.content ?? []).map((c) => serializeBlock(c, depth)).join('\n\n');
      return inner
        .split('\n')
        .map((line) => (line.length > 0 ? `> ${line}` : '>'))
        .join('\n');
    }

    case 'callout': {
      const tone = typeof node.attrs?.tone === 'string' ? node.attrs.tone.toUpperCase() : 'INFO';
      const label = tone === 'WARN' ? 'WARNING' : tone === 'INFO' ? 'NOTE' : tone;
      const inner = (node.content ?? []).map((c) => serializeBlock(c, depth)).join('\n\n');
      const quoted = inner
        .split('\n')
        .map((line) => (line.length > 0 ? `> ${line}` : '>'))
        .join('\n');
      return `> [!${label}]\n${quoted}`;
    }

    case 'horizontalRule':
      return '---';

    case 'bulletList':
      return serializeList(node.content ?? [], false, 1, depth);

    case 'orderedList': {
      const start = typeof node.attrs?.start === 'number' ? node.attrs.start : 1;
      return serializeList(node.content ?? [], true, start, depth);
    }

    case 'taskList':
      return serializeList(node.content ?? [], false, 1, depth);

    case 'table':
      return serializeTable(node.content ?? []);

    case 'collabImage': {
      const alt = typeof node.attrs?.alt === 'string' ? node.attrs.alt : 'image';
      const objectKey = typeof node.attrs?.objectKey === 'string' ? node.attrs.objectKey : '';
      return objectKey ? `![${alt}](${objectKey})` : '';
    }

    default:
      if (node.content) {
        return node.content.map((c) => serializeBlock(c, depth)).join('\n');
      }
      return node.text ?? '';
  }
}

export function proseMirrorJsonToMarkdown(doc: ProseMirrorNodeJson, title?: string): string {
  const body = serializeBlock(doc, 0).trim();
  const trimmedTitle = title?.trim();
  if (trimmedTitle) {
    return body ? `# ${trimmedTitle}\n\n${body}\n` : `# ${trimmedTitle}\n`;
  }
  return body ? `${body}\n` : '';
}

export function sanitizeMarkdownFilename(title: string): string {
  const slug = title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${slug || 'document'}.md`;
}
