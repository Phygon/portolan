import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

// Smoke-Test: Die App lädt, eine kleine CR-Datei geht durch Parser → Worker →
// Karte, und nichts wirft uncaught im Konsolen-Log.
test('lädt eine CR-Datei und rendert die Karte', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });

  await page.goto('/');
  await expect(page).toHaveTitle('portolan · Eressea-Kartenansicht');
  await expect(page.locator('#status')).toHaveText('keine Karte geladen');
  await expect(page.locator('#forget')).toBeDisabled();
  // Lucide hat die <i data-lucide>-Platzhalter in SVGs getauscht.
  await expect(page.locator('#topbar svg.lucide').first()).toBeVisible();
  expect(
    await page.locator('i[data-lucide]').count(),
    'Platzhalter übrig',
  ).toBe(0);

  // tiny.cr über den Datei-Picker laden (derselbe Pfad wie der Drop).
  await page.locator('#file').setInputFiles(resolve('test/fixtures/tiny.cr'));

  // Nach dem Parsen: Status nennt Regionen, „Karte verwerfen" wird aktiviert.
  await expect(page.locator('#status')).toContainText('Regionen', {
    timeout: 15_000,
  });
  await expect(page.locator('#forget')).toBeEnabled();

  expect(errors, `uncaught errors: ${errors.join(' | ')}`).toEqual([]);
});

test('PNG-Export-Dialog wählt Zoom und Optionen und speichert', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('#file').setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#forget')).toBeEnabled({ timeout: 15_000 });

  await page.locator('#exportpng').click();
  const dlg = page.locator('#pngdlg');
  await expect(dlg).toBeVisible();
  // Ohne gewählte Insel ist der Insel-Scope deaktiviert, die Karte exportiert.
  await expect(page.locator('#pngscope option[name=island]')).toBeDisabled();
  await expect(page.locator('#pngsize')).toContainText('ganze Karte');
  await expect(page.locator('#pngsize')).toContainText('px/Hex');

  // Eine feste Zoomstufe ändert die angesagte Größe.
  const auto = await page.locator('#pngsize').textContent();
  await page.locator('#pngzoom').selectOption('16');
  await expect(page.locator('#pngsize')).not.toHaveText(auto!);
  await expect(page.locator('#pngsize')).toContainText('16 px/Hex');

  // Speichern lädt eine PNG-Datei herunter und schließt den Dialog.
  const download = page.waitForEvent('download');
  await page.locator('#pngsave').click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.png$/);

  // Die Datei trägt unsere Metadaten-Chunks: Software, Comment, sRGB.
  const png = readFileSync((await file.path())!);
  expect(png.includes(Buffer.from('sRGB'))).toBe(true);
  expect(png.includes(Buffer.from('Software'))).toBe(true);
  const comment = png.subarray(
    png.indexOf(Buffer.from('Comment')) + 8,
    png.indexOf(Buffer.from('Comment')) + 200,
  );
  expect(comment.includes(Buffer.from('Full plane'))).toBe(true);
  expect(comment.includes(Buffer.from('Terrain images'))).toBe(true);
  // Ohne CR-Name im Comment.
  expect(comment.includes(Buffer.from('tiny.cr'))).toBe(false);
  await expect(dlg).toBeHidden();
  await expect(page.locator('#status')).toContainText('PNG gespeichert', {
    timeout: 15_000,
  });
});

test('Prompt-Suche: ein führender / öffnet die Trefferbox über dem Eingabefeld', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/');
  await page.locator('#file').setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#forget')).toBeEnabled({ timeout: 15_000 });

  await page.locator('#routeinput').click();
  await page.locator('#routeinput').fill('/test');
  // die Trefferbox steht über der Pill und listet Region und Insel
  await expect(page.locator('#promptsearch')).toBeVisible();
  // Regionenzeilen nennen die Insel, auf der sie liegen; der gesuchte Teil
  // des Namens ist hervorgehoben, die Zeile trägt den Tastatur-Hint
  await expect(page.locator('#promptsearch li').first()).toContainText(
    'Region · Insel Test · (0,0)',
  );
  await expect(page.locator('#promptsearch .hl').first()).toHaveText('Test');
  // die Hint-Zeile sitzt fest unter der Scroll-Liste, nicht am Listenende
  await expect(page.locator('#promptsearchwrap .hint')).toContainText('Esc');
  // Enter springt hin: Zeile leer, Box zu, Status nennt den Treffer
  await page.locator('#routeinput').press('Enter');
  await expect(page.locator('#promptsearch')).toBeHidden();
  await expect(page.locator('#routeinput')).toHaveValue('');
  await expect(page.locator('#status')).toContainText('Testheim');

  // ein / in einer Rechnung ist kein Trigger: „12/2“ rechnet, keine Box
  await page.locator('#routeinput').fill('12/2');
  await expect(page.locator('#promptsearch')).toBeHidden();
  await expect(page.locator('#routelab')).toHaveText('6', { timeout: 5_000 });

  expect(errors, `uncaught errors: ${errors.join(' | ')}`).toEqual([]);
});

test('Auto-Navigation: Shift+Enter zeichnet Landweg, ohne Landverbindung Seeweg', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/');
  await page.locator('#file').setInputFiles(resolve('test/fixtures/tiny.cr'));
  // auf die Prompt-Box warten, die im selben nach-Paint-Schritt wie der
  // finale Such-Index eingeblendet wird: #forget ist früher aktiv und die
  // Statuszeile nennt schon vorher „Regionen“ (zeichnung…-Zeile) — beides
  // wäre zu früh, dann läge Enter auf einem leeren Index
  await expect(page.locator('#promptbox')).toBeVisible({ timeout: 15_000 });

  // Enter springt zu Testheim und wählt es — der Startpunkt des Pfads
  await page.locator('#searchinput').fill('Testheim');
  await page.locator('#searchinput').press('Enter');
  await expect(page.locator('#status')).toContainText('Testheim');

  // Shift+Enter navigiert statt zu springen: Landweg zum benachbarten Festland
  await page.locator('#searchinput').fill('Festland');
  await page.locator('#searchinput').press('Shift+Enter');
  await expect(page.locator('#status')).toContainText(
    'Landweg: 1 Hex · Testheim → Festland',
  );

  // ohne Landverbindung fällt die Auto-Navigation automatisch auf den
  // Seeweg zurück (Untergrund liegt hinter leerem Ozean)
  await page.locator('#searchinput').fill('Untergrund');
  await page.locator('#searchinput').press('Shift+Enter');
  await expect(page.locator('#status')).toContainText(
    'Seeweg: 2 Hex · Testheim → Untergrund',
  );
  // die Suche bleibt offen, die Query steht
  await expect(page.locator('#searchinput')).toHaveValue('Untergrund');

  expect(errors, `uncaught errors: ${errors.join(' | ')}`).toEqual([]);
});

test('verwirft die Karte wieder', async ({ page }) => {
  await page.goto('/');
  await page.locator('#file').setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#forget')).toBeEnabled({ timeout: 15_000 });

  await page.locator('#forget').click();
  await expect(page.locator('#status')).toHaveText('keine Karte geladen');
  await expect(page.locator('#forget')).toBeDisabled();
});
