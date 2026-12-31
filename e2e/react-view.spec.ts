import { expect, test } from '@playwright/test';

const missingViewToggles = [
  { id: 'whirls', label: 'Animationen anzeigen' },
  { id: 'ruler', label: 'Koordinatenrand' },
  { id: 'harbors', label: 'Häfen & Leuchttürme' },
  { id: 'ships', label: 'Schiffe' },
  { id: 'landing', label: 'Anlandbarkeit' },
  { id: 'monsters', label: 'Monster' },
  { id: 'lhradius', label: 'Leuchtturm-Radius' },
] as const;

test('React-Ansicht bietet die Referenz-Schalter und merkt ihre Werte', async ({
  page,
}) => {
  await page.goto('/');
  const viewButton = page
    .getByRole('menubar')
    .getByRole('menuitem', { name: 'Ansicht', exact: true });
  await viewButton.click();

  const expectedChecked = new Map<string, boolean>();
  for (const { id, label } of missingViewToggles) {
    const checkbox = page.getByRole('menuitemcheckbox', {
      name: label,
      exact: true,
    });
    await expect(checkbox).toBeVisible();
    await expect(checkbox).toHaveAttribute('id', id);
    await expect(checkbox).toHaveAttribute('aria-label', label);
    const nextChecked =
      (await checkbox.getAttribute('aria-checked')) !== 'true';
    expectedChecked.set(id, nextChecked);
    await page.getByText(label, { exact: true }).click();
    await expect(checkbox).toHaveAttribute('aria-checked', String(nextChecked));
    await expect(page.getByRole('menu')).toBeVisible();
  }

  await page.reload();
  await viewButton.click();
  for (const { id } of missingViewToggles) {
    await expect(page.locator(`#${id}`)).toHaveAttribute(
      'aria-checked',
      String(expectedChecked.get(id)),
    );
  }
});
