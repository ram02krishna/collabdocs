import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

export type CodeTokenKind =
  | 'comment'
  | 'string'
  | 'keyword'
  | 'control'
  | 'type'
  | 'function'
  | 'number'
  | 'constant'
  | 'preprocessor'
  | 'tag'
  | 'attr'
  | 'variable'
  | 'operator';

interface TokenRule {
  kind: CodeTokenKind;
  regex: RegExp;
}

const C_LIKE_KEYWORDS =
  /\b(?:if|else|for|while|do|switch|case|default|break|continue|return|goto|try|catch|finally|throw|throws|new|delete|sizeof|typeof|instanceof|in|of|yield|await|async)\b/;
const C_LIKE_DECL =
  /\b(?:class|struct|enum|union|interface|trait|impl|fn|func|function|def|let|const|var|mut|pub|public|private|protected|static|final|abstract|virtual|override|extern|inline|typedef|using|namespace|package|module|import|export|from|as|extends|implements|with|where|match|sealed|readonly|operator|template|typename|auto|register|volatile)\b/;
const C_LIKE_TYPES =
  /\b(?:void|bool|boolean|byte|char|short|int|long|float|double|unsigned|signed|size_t|string|String|number|bigint|symbol|object|any|unknown|never|undefined|i8|i16|i32|i64|i128|isize|u8|u16|u32|u64|u128|usize|f32|f64|str|char|rune|Vec|Option|Result|Promise|Array|Map|Set|Record|List|Dict|Tuple|Self|Error)\b/;
const COMMON_CONSTANTS =
  /\b(?:true|false|null|nullptr|nil|None|True|False|NaN|Infinity|this|self|super|self)\b/;

const PYTHON_KEYWORDS =
  /\b(?:if|elif|else|for|while|break|continue|return|try|except|finally|raise|with|as|pass|yield|await|async|and|or|not|in|is)\b/;
const PYTHON_DECL = /\b(?:def|class|lambda|import|from|global|nonlocal|del|assert)\b/;

const SQL_KEYWORDS =
  /\b(?:SELECT|FROM|WHERE|JOIN|INNER|LEFT|RIGHT|FULL|OUTER|CROSS|ON|AND|OR|NOT|IN|IS|NULL|AS|ORDER|BY|GROUP|HAVING|LIMIT|OFFSET|INSERT|INTO|VALUES|UPDATE|SET|DELETE|CREATE|ALTER|DROP|TABLE|INDEX|VIEW|DATABASE|PRIMARY|KEY|FOREIGN|REFERENCES|UNIQUE|DEFAULT|CHECK|CONSTRAINT|DISTINCT|UNION|ALL|CASE|WHEN|THEN|ELSE|END|ASC|DESC|EXISTS|BETWEEN|LIKE|ILIKE|RETURNING|WITH|BEGIN|COMMIT|ROLLBACK|EXPLAIN)\b/i;
const SQL_TYPES =
  /\b(?:INT|INTEGER|BIGINT|SMALLINT|SERIAL|TEXT|VARCHAR|CHAR|BOOLEAN|BOOL|FLOAT|DOUBLE|DECIMAL|NUMERIC|DATE|TIME|TIMESTAMP|TIMESTAMPTZ|JSON|JSONB|UUID|BYTEA|BLOB)\b/i;

const BASH_KEYWORDS =
  /\b(?:if|then|else|elif|fi|for|while|until|do|done|case|esac|in|function|return|exit|break|continue|local|export|unset|readonly|source|shift|trap|echo|printf|cd|ls|cat|grep|sed|awk|find|mkdir|rm|cp|mv|chmod|chown|sudo|curl|git|npm|pnpm|yarn|docker|node|python|python3)\b/;

const RUBY_KEYWORDS =
  /\b(?:if|elsif|else|unless|for|while|until|do|end|case|when|break|next|redo|retry|return|begin|rescue|ensure|raise|yield|and|or|not|in|then)\b/;
const RUBY_DECL =
  /\b(?:def|class|module|require|include|extend|attr_reader|attr_writer|attr_accessor|alias|defined\?)\b/;

const HASH_COMMENT_LANGS = new Set([
  'python',
  'ruby',
  'bash',
  'powershell',
  'yaml',
  'toml',
  'r',
  'dockerfile',
  'elixir',
  'graphql',
]);

const DOUBLE_DASH_COMMENT_LANGS = new Set(['sql', 'lua']);
const HTML_COMMENT_LANGS = new Set(['html', 'xml', 'markdown']);

function getRulesForLanguage(language: string): TokenRule[] {
  const lang = language.toLowerCase();
  if (!lang || lang === 'plaintext') {
    return [];
  }

  const rules: TokenRule[] = [];

  // Comments first so keywords/strings inside comments are ignored.
  if (HTML_COMMENT_LANGS.has(lang)) {
    rules.push({ kind: 'comment', regex: /<!--[\s\S]*?-->/y });
  } else if (DOUBLE_DASH_COMMENT_LANGS.has(lang)) {
    rules.push({ kind: 'comment', regex: /--[^\n]*/y });
    if (lang === 'sql') {
      rules.push({ kind: 'comment', regex: /\/\*[\s\S]*?\*\//y });
    } else if (lang === 'lua') {
      rules.push({ kind: 'comment', regex: /--\[\[[\s\S]*?\]\]/y });
    }
  } else if (HASH_COMMENT_LANGS.has(lang)) {
    if (lang === 'python') {
      rules.push({ kind: 'string', regex: /"""[\s\S]*?"""|'''[\s\S]*?'''/y });
    }
    rules.push({ kind: 'comment', regex: /#[^\n]*/y });
  } else if (lang === 'css') {
    rules.push({ kind: 'comment', regex: /\/\*[\s\S]*?\*\//y });
  } else if (lang === 'php') {
    rules.push({ kind: 'comment', regex: /\/\/[^\n]*|#[^\n]*|\/\*[\s\S]*?\*\//y });
  } else if (lang !== 'json') {
    rules.push({ kind: 'comment', regex: /\/\/[^\n]*|\/\*[\s\S]*?\*\//y });
  }

  // Preprocessor directives / decorators / HTML tags.
  if (lang === 'c' || lang === 'cpp' || lang === 'objectivec' || lang === 'csharp') {
    rules.push({ kind: 'preprocessor', regex: /^\s*#\s*[a-zA-Z_][\w]*/my });
  }
  if (
    lang === 'python' ||
    lang === 'typescript' ||
    lang === 'javascript' ||
    lang === 'java' ||
    lang === 'kotlin' ||
    lang === 'dart'
  ) {
    rules.push({ kind: 'preprocessor', regex: /@[a-zA-Z_][\w.]*/y });
  }
  if (lang === 'html' || lang === 'xml') {
    rules.push({ kind: 'tag', regex: /<\/?[a-zA-Z][\w:-]*/y });
    rules.push({ kind: 'attr', regex: /\b[a-zA-Z_:][\w:.-]*(?==)/y });
  }
  if (lang === 'css') {
    rules.push({ kind: 'attr', regex: /[a-z-]+(?=\s*:)/y });
    rules.push({ kind: 'tag', regex: /[.#][a-zA-Z_][\w-]*/y });
    rules.push({ kind: 'constant', regex: /#[0-9a-fA-F]{3,8}\b/y });
  }
  if (lang === 'json' || lang === 'yaml' || lang === 'toml') {
    rules.push({ kind: 'attr', regex: /"(?:\\.|[^"\\])*"(?=\s*:)/y });
    if (lang === 'yaml' || lang === 'toml') {
      rules.push({ kind: 'attr', regex: /[a-zA-Z_][\w.-]*(?=\s*[:=])/y });
    }
    if (lang === 'toml') {
      rules.push({ kind: 'tag', regex: /\[[\w.-]+\]/y });
    }
  }

  // Strings.
  if (lang === 'javascript' || lang === 'typescript') {
    rules.push({ kind: 'string', regex: /`(?:\\.|[^`\\])*`/y });
  }
  rules.push({
    kind: 'string',
    regex: /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/y,
  });

  // Variables in shell / PHP.
  if (lang === 'bash' || lang === 'powershell' || lang === 'php') {
    rules.push({ kind: 'variable', regex: /\$\{?[a-zA-Z_][\w]*\}?/y });
  }

  // Language-specific keywords & types.
  if (lang === 'python') {
    rules.push({ kind: 'control', regex: new RegExp(PYTHON_KEYWORDS.source, 'y') });
    rules.push({ kind: 'keyword', regex: new RegExp(PYTHON_DECL.source, 'y') });
    rules.push({
      kind: 'type',
      regex: /\b(?:int|float|str|bool|list|dict|set|tuple|bytes|object|type|None)\b/y,
    });
    rules.push({ kind: 'constant', regex: /\b(?:True|False|None|self|cls)\b/y });
  } else if (lang === 'sql') {
    rules.push({ kind: 'keyword', regex: new RegExp(SQL_KEYWORDS.source, 'iy') });
    rules.push({ kind: 'type', regex: new RegExp(SQL_TYPES.source, 'iy') });
  } else if (lang === 'bash' || lang === 'powershell') {
    rules.push({ kind: 'keyword', regex: new RegExp(BASH_KEYWORDS.source, 'y') });
  } else if (lang === 'ruby') {
    rules.push({ kind: 'control', regex: new RegExp(RUBY_KEYWORDS.source, 'y') });
    rules.push({ kind: 'keyword', regex: new RegExp(RUBY_DECL.source, 'y') });
    rules.push({ kind: 'constant', regex: /\b(?:true|false|nil|self)\b/y });
    rules.push({ kind: 'attr', regex: /:[a-zA-Z_][\w]*/y });
  } else if (lang === 'json' || lang === 'yaml' || lang === 'toml') {
    rules.push({ kind: 'constant', regex: /\b(?:true|false|null)\b/y });
  } else if (lang === 'markdown') {
    rules.push({ kind: 'keyword', regex: /^#{1,6}\s[^\n]*/my });
    rules.push({ kind: 'string', regex: /`[^`\n]+`/y });
  } else if (lang !== 'html' && lang !== 'xml' && lang !== 'css') {
    rules.push({ kind: 'control', regex: new RegExp(C_LIKE_KEYWORDS.source, 'y') });
    rules.push({ kind: 'keyword', regex: new RegExp(C_LIKE_DECL.source, 'y') });
    rules.push({ kind: 'type', regex: new RegExp(C_LIKE_TYPES.source, 'y') });
    rules.push({ kind: 'constant', regex: new RegExp(COMMON_CONSTANTS.source, 'y') });
  }

  // Numbers.
  rules.push({
    kind: 'number',
    regex:
      /\b(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?)[uUlLfF]?\b/y,
  });

  // Function calls & definitions.
  if (
    lang !== 'json' &&
    lang !== 'yaml' &&
    lang !== 'toml' &&
    lang !== 'html' &&
    lang !== 'xml' &&
    lang !== 'markdown'
  ) {
    rules.push({ kind: 'function', regex: /\b[a-zA-Z_][\w]*(?=\s*\()/y });
  }

  // Operators.
  if (lang !== 'markdown') {
    rules.push({ kind: 'operator', regex: /[=+\-*/%!&|^~<>?:]+/y });
  }

  return rules;
}

export function tokenizeCode(
  code: string,
  language: string,
): Array<{ from: number; to: number; kind: CodeTokenKind }> {
  const rules = getRulesForLanguage(language);
  if (rules.length === 0 || code.length === 0) return [];

  const tokens: Array<{ from: number; to: number; kind: CodeTokenKind }> = [];
  let index = 0;

  while (index < code.length) {
    // Skip whitespace quickly.
    if (/\s/.test(code[index]!)) {
      index += 1;
      continue;
    }

    let matched = false;
    for (const rule of rules) {
      rule.regex.lastIndex = index;
      const match = rule.regex.exec(code);
      if (match && match[0].length > 0) {
        const end = index + match[0].length;
        tokens.push({ from: index, to: end, kind: rule.kind });
        index = end;
        matched = true;
        break;
      }
    }

    if (!matched) {
      index += 1;
    }
  }

  return tokens;
}

/** Clean, predictable formatter: normalizes tabs, trims trailing spaces, and auto-indents braces. */
export function formatCodeBlock(code: string, language: string): string {
  const lines = code.replace(/\r\n?/g, '\n').replace(/\t/g, '  ').split('\n');
  const lang = language.toLowerCase();

  if (lang === 'json') {
    try {
      return JSON.stringify(JSON.parse(code), null, 2);
    } catch {
      // Fall through to line-based cleanup if JSON is incomplete.
    }
  }

  const useBraceIndent = !new Set([
    'python',
    'yaml',
    'toml',
    'markdown',
    'plaintext',
    'sql',
    'bash',
    'dockerfile',
  ]).has(lang);

  if (!useBraceIndent) {
    return lines.map((line) => line.replace(/[ \t]+$/g, '')).join('\n');
  }

  let level = 0;
  const formatted: string[] = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      formatted.push('');
      continue;
    }

    const leadingClose = /^[}\])]/.test(trimmed);
    const currentLevel = Math.max(0, level - (leadingClose ? 1 : 0));
    formatted.push(`${'  '.repeat(currentLevel)}${trimmed}`);

    // Count net brace/bracket delta outside quotes and line comments.
    const stripped = trimmed
      .replace(/\/\/.*$/, '')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`/g, '');

    const opens = (stripped.match(/[{[(]/g) ?? []).length;
    const closes = (stripped.match(/[}\])]/g) ?? []).length;
    level = Math.max(0, currentLevel + (leadingClose ? 1 : 0) + opens - closes);
  }

  return formatted.join('\n');
}

export const codeHighlightPluginKey = new PluginKey<DecorationSet>('collabdocs-code-highlight');

function buildDecorations(doc: Parameters<typeof DecorationSet.create>[0]): DecorationSet {
  const decorations: Decoration[] = [];

  doc.descendants((node, pos) => {
    if (node.type.name !== 'codeBlock') return true;
    const language = (node.attrs.language as string | undefined) || 'plaintext';
    const text = node.textContent;
    if (!text || language === 'plaintext') return false;

    const basePos = pos + 1;
    const tokens = tokenizeCode(text, language);
    for (const token of tokens) {
      decorations.push(
        Decoration.inline(basePos + token.from, basePos + token.to, {
          class: `tok-${token.kind}`,
        }),
      );
    }
    return false;
  });

  return DecorationSet.create(doc, decorations);
}

export function createCodeHighlightPlugin(): Plugin<DecorationSet> {
  return new Plugin<DecorationSet>({
    key: codeHighlightPluginKey,
    state: {
      init(_config, state) {
        return buildDecorations(state.doc);
      },
      apply(tr, oldSet) {
        if (tr.docChanged) {
          return buildDecorations(tr.doc);
        }
        return oldSet;
      },
    },
    props: {
      decorations(state) {
        return this.getState(state) ?? DecorationSet.empty;
      },
    },
  });
}
