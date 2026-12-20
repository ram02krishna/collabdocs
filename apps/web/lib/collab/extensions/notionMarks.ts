import { Mark, mergeAttributes } from '@tiptap/core';

export interface NotionColorOption {
  id: string;
  label: string;
  text: string;
  bg: string;
}

export const NOTION_COLORS: readonly NotionColorOption[] = [
  { id: 'default', label: 'Default', text: '', bg: '' },
  { id: 'gray', label: 'Gray', text: '#6b7280', bg: 'rgba(107, 114, 128, 0.22)' },
  { id: 'brown', label: 'Brown', text: '#92400e', bg: 'rgba(180, 83, 9, 0.18)' },
  { id: 'orange', label: 'Orange', text: '#ea580c', bg: 'rgba(234, 88, 12, 0.18)' },
  { id: 'yellow', label: 'Yellow', text: '#ca8a04', bg: 'rgba(250, 204, 21, 0.28)' },
  { id: 'green', label: 'Green', text: '#16a34a', bg: 'rgba(34, 197, 94, 0.2)' },
  { id: 'blue', label: 'Blue', text: '#2563eb', bg: 'rgba(59, 130, 246, 0.2)' },
  { id: 'purple', label: 'Purple', text: '#7c3aed', bg: 'rgba(124, 58, 237, 0.2)' },
  { id: 'pink', label: 'Pink', text: '#db2777', bg: 'rgba(236, 72, 153, 0.2)' },
  { id: 'red', label: 'Red', text: '#dc2626', bg: 'rgba(239, 68, 68, 0.2)' },
];

export const UnderlineMark = Mark.create({
  name: 'underline',

  parseHTML() {
    return [{ tag: 'u' }, { style: 'text-decoration', consuming: false }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['u', mergeAttributes(HTMLAttributes), 0];
  },

  addKeyboardShortcuts() {
    return {
      'Mod-u': () => this.editor.commands.toggleMark(this.name),
    };
  },
});

export const TextColorMark = Mark.create({
  name: 'textColor',

  addAttributes() {
    return {
      color: {
        default: null,
        parseHTML: (element) => element.style.color || element.getAttribute('data-text-color'),
        renderHTML: (attributes) => {
          if (!attributes.color) return {};
          return {
            'data-text-color': attributes.color as string,
            style: `color: ${attributes.color as string}`,
          };
        },
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-text-color]' }, { style: 'color' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes), 0];
  },
});

export const HighlightColorMark = Mark.create({
  name: 'highlightColor',

  addAttributes() {
    return {
      color: {
        default: null,
        parseHTML: (element) =>
          element.style.backgroundColor || element.getAttribute('data-highlight-color'),
        renderHTML: (attributes) => {
          if (!attributes.color) return {};
          return {
            'data-highlight-color': attributes.color as string,
            style: `background-color: ${attributes.color as string}; border-radius: 0.25rem; padding: 0.05rem 0.2rem;`,
          };
        },
      },
    };
  },

  parseHTML() {
    return [{ tag: 'mark[data-highlight-color]' }, { tag: 'mark' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['mark', mergeAttributes(HTMLAttributes), 0];
  },
});
