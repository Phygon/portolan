import { expect, test } from '@playwright/test';

test('Theme der Shell folgt dem Kartenstil', async ({ page }) => {
  await page.goto('/');
  const root = page.locator('html');
  const meta = page.locator('meta[name="theme-color"]');
  await expect(root).toHaveAttribute('data-theme', 'chart');
  await expect(meta).toHaveAttribute('content', '#17120d');

  await page.getByRole('menuitem', { name: 'Ansicht' }).click();
  await page.getByRole('menuitemradio', { name: 'Schlicht' }).click();
  await expect(root).toHaveAttribute('data-theme', 'slate');
  await expect(meta).toHaveAttribute('content', '#12161c');
});
