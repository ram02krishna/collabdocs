import { expect, test } from '@playwright/test';

test('smoke: register, create document, see it in list, sign out redirects to /login', async ({
  page,
}) => {
  const uniqueEmail = `e2e-${Date.now()}@collabdocs.dev`;
  const docTitle = `E2E Smoke Doc ${Date.now()}`;

  await page.goto('/register');
  await page.getByLabel('Name').fill('Smoke Tester');
  await page.getByLabel('Email').fill(uniqueEmail);
  await page.getByLabel('Password').fill('Password123!');
  await page.getByRole('button', { name: 'Create account' }).click();

  await expect(page).toHaveURL('/');
  await expect(page.getByRole('heading', { name: 'Documents' })).toBeVisible();

  await page.getByPlaceholder('New document title...').fill(docTitle);
  await page.getByRole('button', { name: 'Create document' }).click();

  await expect(page).toHaveURL(/\/d\/[0-9a-f-]+$/);
  await expect(page.getByRole('heading', { name: docTitle })).toBeVisible();

  await page.goto('/');
  await expect(page.getByRole('link', { name: docTitle }).first()).toBeVisible();

  // Sign out and verify visiting / redirects to /login
  await page.getByRole('button', { name: 'User menu' }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page).toHaveURL('/login');

  await page.goto('/');
  await expect(page).toHaveURL('/login');
});
