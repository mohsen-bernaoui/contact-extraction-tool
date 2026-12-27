import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

test('the sample files fill an empty app', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Try it with sample files' }).click();
  await expect(page.getByText('12 addresses')).toBeVisible();
  await page.getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Confirm delete' }).click();
  await expect(page.getByRole('button', { name: 'Try it with sample files' })).toBeVisible();
});

test('moving to another page moves focus to it', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Never list' }).click();
  await expect(page.locator('main')).toBeFocused();
});

const sample = (name: string) => fileURLToPath(new URL(`../../sample/${name}`, import.meta.url));

async function accessible(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes[0]?.target}`)).toEqual([]);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBe(0);
}

test('imports documents, reports the one it cannot read', async ({ page }) => {
  await page.goto('/');
  await accessible(page);
  // Paths and in-memory files cannot be mixed, so everything is read into memory.
  const names = ['suppliers.csv', 'meeting-notes.txt', 'directory.json', 'partners.xlsx'];
  const files = await Promise.all(
    names.map(async (name) => ({ name, mimeType: 'application/octet-stream', buffer: await readFile(sample(name)) })),
  );
  const broken = { name: 'broken.pdf', mimeType: 'application/pdf', buffer: Buffer.from('not a pdf') };
  await page.locator('input[type=file]').setInputFiles([...files, broken]);
  await page.getByRole('button', { name: 'Read 5 files' }).click();
  await expect(page.getByText('not seen before')).toContainText('in 4 files');
  await expect(page.getByText('Skipped broken.pdf')).toBeVisible();
  await accessible(page);
});

test('finds, sorts, exports and never lists contacts', async ({ page }) => {
  await page.goto('/contacts');
  const count = page.getByRole('status').filter({ hasText: 'contact' });
  await expect(count).toContainText('12 contacts');
  await accessible(page);

  await page.getByLabel('Find').fill('demo');
  await expect(count).toContainText('5 contacts');
  await page.getByLabel('Kind').selectOption('repeated');
  await expect(count).toContainText('1 contact');
  await page.getByLabel('Find').fill('');
  await page.getByLabel('Kind').selectOption('');
  await page.getByRole('button', { name: 'Files' }).click();
  await expect(page.locator('th[aria-sort="descending"]')).toContainText('Files');

  await page.getByLabel('Select sales@carthage-data.example.com').check();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link', { name: 'Export selected' }).click(),
  ]);
  const csv = await readFile(await download.path(), 'utf8');
  expect(csv).toContain('sales@carthage-data.example.com');
  expect(csv).not.toContain('info@');

  await page.getByRole('button', { name: 'Never list selected' }).click();
  await expect(count).toContainText('11 contacts');
});

test('keeps a whole domain off the list until allowed again', async ({ page }) => {
  await page.goto('/suppressed');
  await page.getByLabel('Address or domain').fill('nonsense');
  await page.getByRole('button', { name: 'Add to the list' }).click();
  await expect(page.getByRole('alert')).toContainText('Enter an email address or a domain');
  await page.getByLabel('Address or domain').fill('ribat.example.net');
  await page.getByRole('button', { name: 'Add to the list' }).click();
  await expect(page.getByRole('button', { name: 'Allow again: ribat.example.net' })).toBeVisible();
  await accessible(page);

  await page.goto('/contacts');
  await expect(page.getByRole('status').filter({ hasText: 'contact' })).toContainText('9 contacts');
  await page.goto('/suppressed');
  await page.getByRole('button', { name: 'Allow again: ribat.example.net' }).click();
  await page.goto('/contacts');
  await expect(page.getByRole('status').filter({ hasText: 'contact' })).toContainText('11 contacts');
});

test('works on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  for (const path of ['/', '/contacts', '/suppressed']) {
    await page.goto(path);
    await expect(page.locator('h1')).toBeVisible();
    await accessible(page);
  }
});
