import { expect, test } from '@playwright/test';

test('React-Versionshistorie: Changelog, neueste zuerst, mit Copyright und Build-Stempel', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/');
  await page.locator('#changelogbtn').click();
  const dlg = page.locator('#changelogdlg');
  await expect(dlg).toBeVisible();

  // Neuester Abschnitt oben, Datumsformat wie in CHANGELOG.md; Punkte da.
  await expect(dlg.locator('#changelogbody h3').first()).toHaveText(
    /^\d{4}-\d{2}-\d{2}$/,
  );
  const li = dlg.locator('#changelogbody li').first();
  await expect(li).not.toBeEmpty();

  // Der Fuß nennt Copyright und Build-Stempel: SHA · Datum (__BUILD__).
  // \s+ statt Leerzeichen: toHaveText matcht die Regex gegen den rohen
  // Text, auch wenn die Build-Spans im Markup über mehrere Zeilen stehen.
  await expect(dlg.locator('small')).toHaveText(
    /©\s+\d{4}\s+Thomas\s+Gritzan\s+·\s+Build\s+\S+\s+·\s+\d{4}-\d{2}-\d{2}/,
  );

  await page.locator('#changelogclose').click();
  await expect(dlg).toBeHidden();

  expect(errors, `uncaught errors: ${errors.join(' | ')}`).toEqual([]);
});
