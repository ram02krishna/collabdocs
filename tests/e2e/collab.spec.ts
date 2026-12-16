import { expect, test } from '@playwright/test';

test('two browser contexts edit the same document and see each other live', async ({ browser }) => {
  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  const pageA = await ctxA.newPage();
  const pageB = await ctxB.newPage();

  const emailA = `collab-a-${Date.now()}@collabdocs.dev`;
  const emailB = `collab-b-${Date.now()}@collabdocs.dev`;
  const docTitle = `Live Collab Doc ${Date.now()}`;

  // User A registers and creates a document
  await pageA.goto('/register');
  await pageA.getByLabel('Name').fill('Alice Live');
  await pageA.getByLabel('Email').fill(emailA);
  await pageA.getByLabel('Password').fill('Password123!');
  await pageA.getByRole('button', { name: 'Create account' }).click();
  await expect(pageA).toHaveURL('/');

  await pageA.getByPlaceholder('New document title...').fill(docTitle);
  await pageA.getByRole('button', { name: 'Create document' }).click();
  await expect(pageA).toHaveURL(/\/d\/[0-9a-f-]+$/);
  const docUrl = pageA.url();
  const docId = docUrl.split('/d/')[1]!;

  // User B registers
  await pageB.goto('/register');
  await pageB.getByLabel('Name').fill('Bob Live');
  await pageB.getByLabel('Email').fill(emailB);
  await pageB.getByLabel('Password').fill('Password123!');
  await pageB.getByRole('button', { name: 'Create account' }).click();
  await expect(pageB).toHaveURL('/');

  // User A grants editor access to User B via API in pageA context
  const grantOk = await pageA.evaluate(
    async ({ id, targetEmail }) => {
      const res = await fetch(`http://localhost:4000/api/docs/${id}/permissions`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ email: targetEmail, role: 'editor' }),
      });
      return res.ok;
    },
    { id: docId, targetEmail: emailB },
  );
  expect(grantOk).toBe(true);

  // User B opens the same document
  await pageB.goto(docUrl);

  await expect(pageA.getByTestId('sync-status')).toContainText('Synced');
  await expect(pageB.getByTestId('sync-status')).toContainText('Synced');

  // Both see each other in online users list
  await expect(pageA.getByTestId('online-users')).toContainText('Bob Live');
  await expect(pageB.getByTestId('online-users')).toContainText('Alice Live');

  // User A types and User B sees it in near real time
  await pageA.locator('.tiptap').click();
  await pageA.keyboard.type('Hello from Alice! ');
  await expect(pageB.locator('.tiptap')).toContainText('Hello from Alice!');

  // User B types and User A sees it
  await pageB.locator('.tiptap').click();
  await pageB.keyboard.press('End');
  await pageB.keyboard.type('And Bob!');
  await expect(pageA.locator('.tiptap')).toContainText('And Bob!');

  await ctxA.close();
  await ctxB.close();
});
