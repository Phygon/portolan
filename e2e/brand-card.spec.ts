import { expect, test } from '@playwright/test';

test('React-Brand-Card öffnet per Hover und Enter', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle('Portolan · Das ultimative Kartentool');
  await expect(
    page.getByText('Eressea-Kartenansicht', { exact: true }),
  ).toHaveCount(0);

  const brand = page.locator('.brand');
  const trigger = page.getByRole('button', { name: 'portolan', exact: true });
  const card = page.locator('#portolan-info');
  await expect(card).toBeHidden();

  await brand.hover();
  await expect(card).toBeVisible();
  const image = card.getByRole('img');
  await expect(image).toBeVisible();
  await expect(image).toHaveAttribute('src', './portolan-chart.jpg');
  await expect(
    card.getByRole('link', { name: 'Portolankarte', exact: true }),
  ).toHaveAttribute('href', 'https://de.wikipedia.org/wiki/Portolankarte');

  await page.mouse.move(0, 0);
  await expect(card).toBeHidden();
  await trigger.focus();
  await expect(card).toBeHidden();
  await page.keyboard.press('Enter');
  await expect(card).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(card).toBeHidden();
});
