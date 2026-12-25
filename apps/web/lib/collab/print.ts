/**
 * Printing the live app clips the document to the scrolling shell. Instead, a clean copy of the
 * editor is placed directly under <body> for the duration of the print (menu action or Ctrl+P).
 */
export function registerDocumentPrint(source: HTMLElement, getTitle: () => string): () => void {
  let cleanup: (() => void) | null = null;

  const before = () => {
    cleanup?.();
    const title = getTitle() || 'Untitled';
    const root = document.createElement('div');
    root.id = 'print-root';
    root.className = 'collab-editor';

    const heading = document.createElement('h1');
    heading.className = 'print-title';
    heading.textContent = title;

    const body = source.cloneNode(true) as HTMLElement;
    body
      .querySelectorAll(
        '.collaboration-carets__caret, .ProseMirror-gapcursor, .collab-code-block > [contenteditable="false"]',
      )
      .forEach((node) => node.remove());
    body.removeAttribute('contenteditable');
    // cloneNode copies attributes, not the live checked state.
    const boxes = source.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
    body
      .querySelectorAll<HTMLInputElement>('input[type="checkbox"]')
      .forEach((box, i) => box.toggleAttribute('checked', boxes[i]?.checked ?? false));
    body.querySelectorAll('img').forEach((img) => (img.loading = 'eager'));

    root.append(heading, body);
    document.body.append(root);

    const html = document.documentElement;
    const wasDark = html.classList.contains('dark');
    html.classList.remove('dark');
    document.body.classList.add('printing-document');
    const previousTitle = document.title;
    document.title = title; // default PDF filename

    cleanup = () => {
      root.remove();
      document.body.classList.remove('printing-document');
      if (wasDark) html.classList.add('dark');
      document.title = previousTitle;
      cleanup = null;
    };
  };
  const after = () => cleanup?.();

  window.addEventListener('beforeprint', before);
  window.addEventListener('afterprint', after);
  return () => {
    window.removeEventListener('beforeprint', before);
    window.removeEventListener('afterprint', after);
    after();
  };
}
