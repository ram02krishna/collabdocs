import { expect, test } from '@playwright/test';

test('local-first editor: typed content survives page reload via IndexedDB', async ({ page }) => {
  const uniqueEmail = `local-${Date.now()}@collabdocs.dev`;
  const docTitle = `Offline Ready Doc ${Date.now()}`;
  const typedText = `Local-first persistence check ${Date.now()}`;

  await page.goto('/register');
  await page.getByLabel('Name').fill('Local Editor User');
  await page.getByLabel('Email').fill(uniqueEmail);
  await page.getByLabel('Password').fill('Password123!');
  await page.getByRole('button', { name: 'Create account' }).click();

  await expect(page).toHaveURL('/');
  await page.getByPlaceholder('New document title...').fill(docTitle);
  await page.getByRole('button', { name: 'Create document' }).click();

  await expect(page).toHaveURL(/\/d\/[0-9a-f-]+$/);
  const editor = page.locator('.tiptap');
  await expect(editor).toBeVisible();
  await editor.click();
  await page.keyboard.type(typedText);

  await expect(page.getByTestId('saved-locally')).toBeVisible();
  await expect(editor).toContainText(typedText);

  // Give IndexedDB a brief moment to flush the update before reload
  await page.waitForTimeout(300);
  await page.reload();

  await expect(page.locator('.tiptap')).toContainText(typedText);
});
