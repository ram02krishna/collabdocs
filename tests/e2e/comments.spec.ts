import { expect, test } from '@playwright/test';

test('anchored comments stay on the right text while a third user types before the range', async ({
  browser,
}) => {
  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  const ctxC = await browser.newContext();
  const pageA = await ctxA.newPage();
  const pageB = await ctxB.newPage();
  const pageC = await ctxC.newPage();

  const ts = Date.now();
  const emailA = `comment-a-${ts}@collabdocs.dev`;
  const emailB = `comment-b-${ts}@collabdocs.dev`;
  const emailC = `comment-c-${ts}@collabdocs.dev`;

  async function register(page: typeof pageA, name: string, email: string) {
    await page.goto('/register');
    await page.getByLabel('Name').fill(name);
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill('Password123!');
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page).toHaveURL('/');
  }

  await register(pageA, 'Alice Commenter', emailA);
  await register(pageB, 'Bob Commenter', emailB);
  await register(pageC, 'Charlie Editor', emailC);

  await pageA.getByPlaceholder('New document title...').fill(`Comment Anchor ${ts}`);
  await pageA.getByRole('button', { name: 'Create document' }).click();
  await expect(pageA).toHaveURL(/\/d\/[0-9a-f-]+$/);
  const docUrl = pageA.url();
  const docId = docUrl.split('/d/')[1]!;

  // Grant Bob commenter role and Charlie editor role
  await pageA.evaluate(
    async ({ id, bEmail, cEmail }) => {
      for (const [email, role] of [
        [bEmail, 'commenter'],
        [cEmail, 'editor'],
      ] as const) {
        await fetch(`http://localhost:4000/api/docs/${id}/permissions`, {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: JSON.stringify({ email, role }),
        });
      }
    },
    { id: docId, bEmail: emailB, cEmail: emailC },
  );

  await pageB.goto(docUrl);
  await pageC.goto(docUrl);

  await expect(pageA.getByTestId('sync-status')).toContainText('Synced');
  await expect(pageB.getByTestId('sync-status')).toContainText('Synced');
  await expect(pageC.getByTestId('sync-status')).toContainText('Synced');

  // Alice types base text
  const editorA = pageA.locator('.tiptap');
  await editorA.click();
  await pageA.keyboard.type('Intro target phrase here');
  await expect(pageB.locator('.tiptap')).toContainText('Intro target phrase here');
  await expect(pageC.locator('.tiptap')).toContainText('Intro target phrase here');

  // Helper to select "target phrase" inside a page's TipTap paragraph (ignoring caret labels)
  async function selectPhrase(page: typeof pageA, phrase: string) {
    await page.evaluate(async (target) => {
      const p = document.querySelector('.tiptap p');
      if (!p) return;
      const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
          const parent = node.parentElement;
          if (parent?.closest('.collaboration-carets__caret, .collaboration-carets__label')) {
            return NodeFilter.FILTER_REJECT;
          }
          return NodeFilter.FILTER_ACCEPT;
        },
      });
      const segments: Array<{ node: Text; start: number; end: number }> = [];
      let fullText = '';
      let current = walker.nextNode() as Text | null;
      while (current) {
        const len = current.nodeValue?.length ?? 0;
        segments.push({ node: current, start: fullText.length, end: fullText.length + len });
        fullText += current.nodeValue ?? '';
        current = walker.nextNode() as Text | null;
      }
      const idx = fullText.indexOf(target);
      if (idx === -1) return;
      const endIdx = idx + target.length;
      const startSeg = segments.find((s) => idx >= s.start && idx <= s.end);
      const endSeg = segments.find((s) => endIdx >= s.start && endIdx <= s.end);
      if (!startSeg || !endSeg) return;
      const range = document.createRange();
      range.setStart(startSeg.node, idx - startSeg.start);
      range.setEnd(endSeg.node, endIdx - endSeg.start);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    }, phrase);
  }

  // Alice and Bob both comment on "target phrase"
  await selectPhrase(pageA, 'target phrase');
  await pageA.getByRole('button', { name: 'Comments' }).click();
  await pageA
    .getByPlaceholder('Select text in the editor and write a comment...')
    .fill('Alice note');
  await pageA.getByRole('button', { name: 'Add comment' }).click();
  await expect(pageA.getByTestId('comments-sidebar')).toContainText('Alice note');

  await selectPhrase(pageB, 'target phrase');
  await pageB.getByRole('button', { name: 'Comments' }).click();
  await pageB.getByPlaceholder('Select text in the editor and write a comment...').fill('Bob note');
  await pageB.getByRole('button', { name: 'Add comment' }).click();
  await expect(pageB.getByTestId('comments-sidebar')).toContainText('Bob note');

  // Charlie places cursor at offset 0 BEFORE "Intro target phrase here" and types a long prefix
  const editorC = pageC.locator('.tiptap');
  await editorC.click();
  await pageC.keyboard.press('Home');
  await pageC.keyboard.press('Control+Home');
  await pageC.keyboard.type('PREFIX_SHIFT_1234567890 ');

  await expect(editorA).toContainText(/PREFIX_SHIFT_1234567890 .*Intro target phrase here/);

  // Both comment anchors must still resolve to "target phrase", NOT shifted text!
  const anchors = pageA.getByTestId('comment-anchor-text');
  await expect(anchors).toHaveCount(2);
  await expect(anchors.nth(0)).toContainText('target phrase');
  await expect(anchors.nth(1)).toContainText('target phrase');

  await ctxA.close();
  await ctxB.close();
  await ctxC.close();
});
