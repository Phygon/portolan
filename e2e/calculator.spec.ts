import { resolve } from 'node:path';

import { expect, test } from '@playwright/test';

async function openTiny(page: import('@playwright/test').Page): Promise<void> {
  await page.goto('/');
  await page
    .locator('input[type="file"]')
    .setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#promptbox')).toBeVisible({ timeout: 15_000 });
}

test('React-Prompt: Suche springt und eine Route wird angehängt', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openTiny(page);

  await page.locator('#routeinput').fill('/Testheim');
  await expect(page.locator('#promptsearchwrap')).toBeVisible();
  await page.locator('#routeinput').press('Shift+Enter');
  await expect(page.getByRole('status').last()).toContainText('Testheim');

  await page.locator('#routeinput').fill('ROUTE /Festland');
  await expect(page.locator('#promptsearchwrap')).toBeVisible();
  await page.locator('#routeinput').press('Enter');
  await expect(page.locator('#routeinput')).toHaveValue('ROUTE W ');
  await page.locator('#routeinput').press('Enter');
  await expect(page.locator('#routeinput')).toHaveValue('');
  await expect(page.locator('#ansline button').last()).toHaveText(
    'ROUTE W = 1',
  );
  expect(errors).toEqual([]);
});

test('React-Taschenrechner: Antworten und ans bleiben verfügbar', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openTiny(page);

  await page.locator('#routeinput').fill('1+2');
  await expect(page.locator('#routelab')).toHaveText('3');
  await page.locator('#routeinput').press('Enter');
  await expect(page.locator('#routeinput')).toHaveValue('');
  await expect(page.locator('#ansline button')).toHaveText(['1+2 = 3']);

  await page.locator('#routeinput').fill('ans*2');
  await expect(page.locator('#routelab')).toHaveText('6');
  await page.locator('#routeinput').press('Enter');
  await expect(page.locator('#ansline button').last()).toHaveText('ans*2 = 6');
  expect(errors).toEqual([]);
});

test('React-Prompt: eine andere Karte verwirft Prompt und Antwort-Stapel', async ({
  page,
}) => {
  await openTiny(page);
  await page.locator('#routeinput').fill('1+2');
  await page.locator('#routeinput').press('Enter');
  await expect(page.locator('#ansline button')).toHaveText(['1+2 = 3']);

  await page
    .locator('input[type="file"]')
    .setInputFiles(resolve('test/fixtures/tiny2.cr'));
  await expect(page.locator('#report-detail')).toContainText('tiny2.cr', {
    timeout: 15_000,
  });
  await expect(page.locator('#routeinput')).toHaveValue('');
  await expect(page.locator('#ansline')).toBeHidden();
});

test('React-Prompt: Route und Antwort-Stapel überleben einen Reload', async ({
  page,
}) => {
  await openTiny(page);
  await page.locator('#routeinput').fill('1+2');
  await page.locator('#routeinput').press('Enter');
  await page.locator('#routeinput').fill('/Testheim');
  await page.locator('#routeinput').press('Shift+Enter');
  await page.locator('#routeinput').fill('ROUTE O');
  await page.waitForTimeout(800);

  await page.reload();
  await expect(page.locator('#promptbox')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('#routeinput')).toHaveValue('ROUTE O');
  await expect(page.locator('#ansline button')).toHaveText(['1+2 = 3']);
  await expect(page.locator('#detail')).toContainText('Testheim');
});

test('React-Prompt: Tastatur-Hinweis verschwindet bei Fokus und Antwort', async ({
  page,
}) => {
  await openTiny(page);
  const hint = page.locator('#promptbox kbd');
  await expect(hint).toHaveCSS('opacity', '1');
  const promptBox = await page.locator('#promptbox').boundingBox();
  const hintBox = await hint.boundingBox();
  if (!promptBox || !hintBox) throw new Error('Prompt-Box nicht messbar');
  expect(
    promptBox.x + promptBox.width - hintBox.x - hintBox.width,
  ).toBeGreaterThanOrEqual(12);

  await page.locator('#routeinput').focus();
  await expect(hint).toHaveCSS('opacity', '0');

  await page.locator('#routeinput').fill('1+2');
  await expect(page.locator('#routelab')).toHaveText('3');
  const answerBox = await page.locator('#routelab').boundingBox();
  if (!answerBox) throw new Error('Antwort-Pill nicht messbar');
  expect(
    promptBox.x + promptBox.width - answerBox.x - answerBox.width,
  ).toBeLessThanOrEqual(24);
  await page.locator('#routeinput').evaluate((element) => element.blur());
  await expect(hint).toHaveCSS('opacity', '0');

  await page.locator('#routeinput').fill('');
  await expect(page.locator('#routelab')).toHaveText('');
  await page.locator('#routeinput').evaluate((element) => element.blur());
  await expect(hint).toHaveCSS('opacity', '1');
});

test('React-Taschenrechner: Fehler, ans und Zeilenvariablen', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openTiny(page);

  await page.locator('#routeinput').fill('x+1');
  await expect(page.locator('#routelab')).toContainText('nicht gesetzt', {
    timeout: 5_000,
  });
  await page.locator('#routeinput').press('Enter');
  await expect(page.locator('#promptbox')).toHaveClass(/flash-error/);

  await page.locator('#routeinput').fill('1+2');
  await page.locator('#routeinput').press('Enter');
  await expect(page.locator('#routeinput')).toHaveValue('');
  await expect(page.locator('#routelab')).toHaveText('');
  await expect(page.locator('#promptbox kbd')).toHaveCSS('opacity', '0');
  await expect(page.locator('#ansline button')).toHaveText(['1+2 = 3']);
  await expect(page.locator('#ansline button')).toHaveCSS('cursor', 'pointer');
  await page.locator('#ansline button').click();
  await expect(page.locator('#routeinput')).toHaveValue('1+2');

  await page.locator('#routeinput').fill('ans*2');
  await expect(page.locator('#routelab')).toHaveText('6', { timeout: 5_000 });
  await page.locator('#routeinput').fill('ans*3');
  await expect(page.locator('#routelab')).toHaveText('9', { timeout: 5_000 });
  await page.locator('#routeinput').press('Enter');
  await expect(page.locator('#routelab')).toHaveText('');
  await expect(page.locator('#routeinput')).toHaveValue('');
  await page.locator('#routeinput').fill('ans+1');
  await expect(page.locator('#routelab')).toHaveText('10', { timeout: 5_000 });

  await page.locator('#routeinput').fill('route o o');
  await page.locator('#routeinput').press('Enter');
  await expect(page.locator('#routeinput')).toHaveValue('');
  await expect(page.locator('#routelab')).toHaveText('');
  await expect(page.locator('#ansline button').last()).toHaveText(
    'route o o = 2',
  );
  await page.locator('#routeinput').fill('ans*3');
  await expect(page.locator('#routelab')).toHaveText('6', { timeout: 5_000 });

  await page.locator('#routeinput').fill('/Testheim');
  await page.locator('#routeinput').press('Shift+Enter');
  await page.locator('#routeinput').fill('x+1');
  await expect(page.locator('#routelab')).toHaveText('1', { timeout: 5_000 });

  await page.locator('#routeinput').fill('route o o KÄSE');
  await expect(page.locator('#routelab')).toContainText('unbekannt', {
    timeout: 5_000,
  });
  await page.locator('#routeinput').press('Enter');
  await expect(page.locator('#routeinput')).toHaveValue('route o o KÄSE');
  await expect(page.locator('#promptbox')).toHaveClass(/flash-error/);

  await page.locator('#routeinput').fill('draft text');
  await page.locator('#routeinput').press('ArrowUp');
  await expect(page.locator('#routeinput')).toHaveValue('route o o');
  await page.locator('#routeinput').press('ArrowUp');
  await expect(page.locator('#routeinput')).toHaveValue('ans*3');
  await page.locator('#routeinput').press('Escape');
  await expect(page.locator('#routeinput')).toHaveValue('draft text');
  await page.locator('#routeinput').fill('');
  await page.locator('#routeinput').press('ArrowUp');
  await expect(page.locator('#routeinput')).toHaveValue('route o o');
  await page.locator('#routeinput').press('ArrowDown');
  await expect(page.locator('#routeinput')).toHaveValue('');

  await page.locator('#routeinput').fill('1+KÄSE');
  await expect(page.locator('#routehl .bad')).toHaveCount(1);
  await page.locator('#routeinput').press('ArrowUp');
  await expect(page.locator('#routeinput')).toHaveValue('route o o');
  await expect(page.locator('#routehl .bad')).toHaveCount(0);
  await page.locator('#routeinput').press('Escape');
  await expect(page.locator('#routehl .bad')).toHaveCount(1);

  await page.locator('#routeinput').fill('1+');
  await page.locator('#routeinput').press('Enter');
  await expect(page.locator('#routehl .bad')).toHaveCount(0);
  await expect(page.locator('#routeinput')).toHaveValue('1+');
  await expect(page.locator('#promptbox')).toHaveClass(/flash-error/);

  await page.locator('#routeinput').fill('');
  await page.locator('#routeinput').press('Enter');
  await expect(page.locator('#ansline')).toBeHidden();
  await expect(page.locator('#promptbox')).not.toHaveClass(/flash-error/);
  expect(errors).toEqual([]);
});

test('React-Taschenrechner: x, y und plane folgen der Auswahl', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openTiny(page);

  // Untergrund liegt bei (-1,2) auf Ebene 0; die Werte sind nicht alle null.
  await page.locator('#routeinput').fill('/Untergrund');
  await page.locator('#routeinput').press('Shift+Enter');
  await page.locator('#routeinput').fill('x+y+plane');
  await expect(page.locator('#routelab')).toHaveText('1', {
    timeout: 5_000,
  });

  await page.locator('#routeinput').fill('x');
  await expect(page.locator('#routelab')).toHaveText('-1', {
    timeout: 5_000,
  });
  await page.locator('#routeinput').fill('y');
  await expect(page.locator('#routelab')).toHaveText('2', {
    timeout: 5_000,
  });
  await page.locator('#routeinput').fill('plane');
  await expect(page.locator('#routelab')).toHaveText('0', {
    timeout: 5_000,
  });
  expect(errors).toEqual([]);
});

test('React-Taschenrechner: REGION verwendet CR-Werte', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openTiny(page);

  await page.locator('#routeinput').fill('REGION.Bauern');
  await expect(page.locator('#routelab')).toContainText('nicht gesetzt', {
    timeout: 5_000,
  });

  await page.locator('#routeinput').fill('/Testheim');
  await page.locator('#routeinput').press('Shift+Enter');
  await page.locator('#routeinput').fill('REGION.Bauern');
  await expect(page.locator('#routelab')).toHaveText('6000', {
    timeout: 5_000,
  });

  await page.locator('#routeinput').fill('REGION.Bauern + REGION.Silber*10');
  await expect(page.locator('#routelab')).toHaveText('8500', {
    timeout: 5_000,
  });

  await page.locator('#routeinput').fill('REGION[0,0].Bauern');
  await expect(page.locator('#routelab')).toHaveText('6000', {
    timeout: 5_000,
  });
  await page.locator('#routeinput').fill('REGION[-1,0].Bauern');
  await expect(page.locator('#routelab')).toContainText('in Region -1,0', {
    timeout: 5_000,
  });
  await page.locator('#routeinput').fill('REGION[99,99].Bauern');
  await expect(page.locator('#routelab')).toContainText('nicht gefunden', {
    timeout: 5_000,
  });
  await page.locator('#routeinput').fill('REGION[2,2,7].Bauern');
  await expect(page.locator('#routelab')).toHaveText('5', { timeout: 5_000 });
  await page.locator('#routeinput').fill('REGION[2,2,0].Bauern');
  await expect(page.locator('#routelab')).toContainText(
    'Ebene 0 nicht gefunden',
    {
      timeout: 5_000,
    },
  );

  await page.locator('#routeinput').fill('REGION.Käse');
  await expect(page.locator('#routelab')).toContainText(
    'Unbekanntes Attribut',
    { timeout: 5_000 },
  );
  await expect(page.locator('#routehl .bad')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('React-Taschenrechner: REGION ergänzt Attribute', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openTiny(page);

  await page.locator('#routeinput').fill('/Testheim');
  await page.locator('#routeinput').press('Shift+Enter');

  await page.locator('#routeinput').fill('REGION.');
  await expect(page.locator('#prompthelpwrap')).toBeVisible();
  await expect(page.locator('#prompthelp .name')).toHaveText([
    'id',
    'Bauern',
    'Silber',
  ]);
  await expect(page.locator('#prompthelp .kind').first()).toHaveText('= 1');

  await page.locator('#routeinput').fill('REGION.Ba');
  await expect(page.locator('#prompthelp .name')).toHaveText(['Bauern']);

  await page.locator('#routeinput').fill('REGION.Ba+1');
  await page.locator('#routeinput').press('Enter');
  await expect(page.locator('#routeinput')).toHaveValue('REGION.Bauern+1');
  await expect(page.locator('#routelab')).toHaveText('6001', {
    timeout: 5_000,
  });

  await page.locator('#routeinput').fill('REGION.Bauern');
  await expect(page.locator('#prompthelpwrap')).toBeHidden();
  await page.locator('#routeinput').press('Enter');
  await expect(page.locator('#routeinput')).toHaveValue('');
  await expect(page.locator('#ansline button').last()).toHaveText(
    'REGION.Bauern = 6000',
  );

  await page.locator('#routeinput').fill('REGION.Ba');
  await expect(page.locator('#prompthelpwrap')).toBeVisible();
  await page.locator('#routeinput').press('Escape');
  await expect(page.locator('#prompthelpwrap')).toBeHidden();
  await expect(page.locator('#routeinput')).toHaveValue('REGION.Ba');

  await page.locator('#routeinput').fill('$REGION');
  await expect(page.locator('#prompthelp li')).toHaveCount(1);
  await page.locator('#routeinput').press('Enter');
  await expect(page.locator('#routeinput')).toHaveValue('REGION.');
  await expect(page.locator('#prompthelp .name')).toHaveText([
    'id',
    'Bauern',
    'Silber',
  ]);
  expect(errors).toEqual([]);
});

test('React-Prompt: Cheat-sheet fügt Funktionen und Variablen ein', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openTiny(page);

  await page.locator('#routeinput').fill('$sq');
  await expect(page.locator('#prompthelpwrap')).toBeVisible();
  await expect(page.locator('#prompthelp .name').first()).toHaveText('sqrt(x)');
  await page.locator('#routeinput').press('Enter');
  await expect(page.locator('#routeinput')).toHaveValue('sqrt(');
  await expect(page.locator('#prompthelpwrap')).toBeHidden();
  await page.locator('#routeinput').type('9)');
  await expect(page.locator('#routelab')).toHaveText('3', { timeout: 5_000 });
  await page.locator('#routeinput').press('Enter');
  await expect(page.locator('#routeinput')).toHaveValue('');

  await page.locator('#routeinput').fill('1+$sq');
  await expect(page.locator('#prompthelpwrap')).toBeVisible();
  await page.locator('#routeinput').press('Enter');
  await expect(page.locator('#routeinput')).toHaveValue('1+sqrt(');
  await page.locator('#routeinput').type('4)');
  await expect(page.locator('#routelab')).toHaveText('3', { timeout: 5_000 });
  await page.locator('#routeinput').press('Enter');
  await expect(page.locator('#routeinput')).toHaveValue('');

  await page.locator('#routeinput').fill('$ ans');
  await expect(page.locator('#prompthelpwrap')).toBeVisible();
  await expect(page.locator('#prompthelp li')).toHaveCount(1);
  await expect(page.locator('#prompthelp .name').first()).toHaveText('ans');

  await page.locator('#routeinput').fill('$');
  await expect(page.locator('#prompthelpwrap')).toBeVisible();
  await expect(page.locator('#prompthelp li')).toHaveCount(21);
  await expect(page.locator('#prompthelp li').first()).toContainText(
    'letzte Antwort = 3',
  );
  await expect(page.locator('#prompthelp li').nth(1)).toContainText(
    'X der Auswahl — ohne Auswahl',
  );
  await page.locator('#routeinput').press('Escape');
  await expect(page.locator('#routeinput')).toHaveValue('');
  await expect(page.locator('#prompthelpwrap')).toBeHidden();

  await page.locator('#routeinput').fill('$');
  await expect(page.locator('#prompthelpwrap')).toBeVisible();
  await page.locator('#map').click({ position: { x: 60, y: 60 } });
  await expect(page.locator('#prompthelpwrap')).toBeHidden();
  await page.locator('#map').click({ position: { x: 140, y: 140 } });
  await expect(page.locator('#prompthelpwrap')).toBeHidden();
  await page.locator('#routeinput').fill('/Testheim');
  await expect(page.locator('#promptsearchwrap')).toBeVisible();
  await page.locator('#map').click({ position: { x: 60, y: 60 } });
  await expect(page.locator('#promptsearchwrap')).toBeHidden();
  await page.locator('#map').click({ position: { x: 140, y: 140 } });
  await expect(page.locator('#promptsearchwrap')).toBeHidden();
  await page.locator('#routeinput').fill('');

  await page.locator('#routeinput').fill('1+');
  await page.locator('#promptmode [data-mode="expr"]').click();
  await expect(page.locator('#prompthelpwrap')).toBeVisible();
  await page.locator('#prompthelp li', { hasText: /^pi/ }).first().click();
  await expect(page.locator('#routeinput')).toHaveValue('1+pi');
  await expect(page.locator('#prompthelpwrap')).toBeHidden();
  await expect(page.locator('#routelab')).toContainText('4.14', {
    timeout: 5_000,
  });
  expect(errors).toEqual([]);
});

test('React-Prompt: Antwort-Verlauf stapelt und restauriert Zeilen', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openTiny(page);

  for (const formula of ['1+2', '2+2', '3+3', '4+4']) {
    await page.locator('#routeinput').fill(formula);
    await page.locator('#routeinput').press('Enter');
  }
  await expect(page.locator('#ansline button')).toHaveCount(3);
  await expect(page.locator('#ansline button')).toHaveText([
    '2+2 = 4',
    '3+3 = 6',
    '4+4 = 8',
  ]);

  await page.locator('#routeinput').fill('ans');
  await expect(page.locator('#routelab')).toHaveText('8', { timeout: 5_000 });
  await page.locator('#routeinput').fill('');
  await page.locator('#ansline button').first().click();
  await expect(page.locator('#routeinput')).toHaveValue('2+2');

  await page.locator('#routeinput').fill('');
  await page.locator('#routeinput').press('Enter');
  await expect(page.locator('#ansline')).toBeHidden();
  expect(errors).toEqual([]);
});

test('React-Prompt: führendes / öffnet die Trefferbox', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openTiny(page);

  await page.locator('#routeinput').click();
  await page.locator('#routeinput').fill('/test');
  await expect(page.locator('#promptsearch')).toBeVisible();
  await expect(page.locator('#promptsearch li').first()).toContainText(
    'Insel Test · (0,0)',
  );
  await expect(page.locator('#promptsearch li').first()).not.toContainText(
    'Region',
  );
  await expect(page.locator('#promptsearch .hl').first()).toHaveText('Test');
  await expect(page.locator('#promptsearchwrap .hint')).toContainText('Esc');

  await page.locator('#routeinput').press('Enter');
  await expect(page.locator('#promptbox')).toHaveClass(/flash-error/);
  await expect(page.locator('#promptsearch')).toBeVisible();
  await expect(page.locator('#routeinput')).toHaveValue('/test');

  await page.locator('#routeinput').fill('/qqqqqq');
  await expect(page.locator('#promptsearch .none')).toBeVisible();
  await page.locator('#routeinput').press('Enter');
  await expect(page.locator('#promptbox')).toHaveClass(/flash-error/);

  await page.locator('#routeinput').fill('12/2');
  await expect(page.locator('#promptsearch')).toBeHidden();
  await expect(page.locator('#routelab')).toHaveText('6', { timeout: 5_000 });
  expect(errors).toEqual([]);
});

test('React-Prompt: Enter fügt Weg hinzu, Shift+Enter springt', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openTiny(page);

  await page.locator('#routeinput').fill('/Festland');
  await expect(page.locator('#promptsearchwrap')).toBeVisible({
    timeout: 5_000,
  });
  await page.locator('#routeinput').press('Shift+Enter');
  await expect(page.locator('#status')).toContainText('Festland');
  await expect(page.locator('#routeinput')).toHaveValue('/Festland');

  await page.locator('#routeinput').fill('ROUTE /Untergrund');
  await expect(page.locator('#promptsearchwrap')).toBeVisible({
    timeout: 5_000,
  });
  await page.locator('#routeinput').press('Enter');
  await expect(page.locator('#routeinput')).toHaveValue(/^ROUTE \S+ \S+ $/);
  expect(errors).toEqual([]);
});

test('React-Prompt: /name in einer Route wird aufgelöst', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openTiny(page);

  await page.locator('#routeinput').fill('/Testheim');
  await page.locator('#routeinput').press('Shift+Enter');

  await page.locator('#routeinput').fill('ROUTE /Festland');
  await expect(page.locator('#promptsearchwrap')).toBeVisible({
    timeout: 5_000,
  });
  await expect(page.locator('#routeinput')).toHaveValue('ROUTE /Festland');
  await expect(page.locator('#routelab')).not.toContainText('unbekannt');
  await page.locator('#routeinput').press('Enter');
  await expect(page.locator('#routeinput')).toHaveValue('ROUTE W ');
  await expect(page.locator('#promptsearchwrap')).toBeHidden();

  await page.locator('#routeinput').press('Enter');
  await expect(page.locator('#routeinput')).toHaveValue('');
  await expect(page.locator('#ansline button').last()).toHaveText(
    'ROUTE W = 1',
  );

  await page.locator('#routeinput').fill('/Festland');
  await expect(page.locator('#promptsearchwrap')).toBeVisible({
    timeout: 5_000,
  });
  await page.locator('#routeinput').press('Enter');
  await expect(page.locator('#routeinput')).toHaveValue('ROUTE W ');
  expect(errors).toEqual([]);
});

test('React-Prompt: Such-Popover zeigt Wegdistanz und Delta', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openTiny(page);

  await page.locator('#routeinput').fill('/Festland');
  await expect(page.locator('#promptsearchwrap')).toBeVisible({
    timeout: 5_000,
  });
  await page.locator('#routeinput').press('Shift+Enter');
  await expect(page.locator('#status')).toContainText('Festland', {
    timeout: 5_000,
  });

  await page.locator('#routeinput').fill('/Testheim');
  await expect(page.locator('#promptsearchwrap')).toBeVisible({
    timeout: 5_000,
  });
  await expect(page.locator('#routelab')).toHaveText('+1 Region');
  await expect(
    page.locator('#promptsearch li', { hasText: 'Testheim' }).first(),
  ).toContainText('1 Hex');

  await page.locator('#routeinput').fill('ROUTE O O O /Testheim');
  await expect(page.locator('#promptsearchwrap')).toBeVisible({
    timeout: 5_000,
  });
  await expect(page.locator('#routelab')).toHaveText('3 +2 Regionen');
  await expect(
    page.locator('#promptsearch li', { hasText: 'Testheim' }).first(),
  ).toContainText('2 Hex');
  expect(errors).toEqual([]);
});

test('React-Prompt: Shift+Hover trägt das Delta im Chip', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openTiny(page);

  await page.locator('#routeinput').fill('/Testheim');
  await expect(page.locator('#promptsearchwrap')).toBeVisible({
    timeout: 5_000,
  });
  await page.locator('#routeinput').press('Shift+Enter');
  await expect(page.locator('#status')).toContainText('Testheim', {
    timeout: 5_000,
  });
  // Der Sprung zur Region animiert kurz; erst danach liegt sie im Zentrum.
  await page.waitForTimeout(600);

  await page.locator('#routeinput').fill('ROUTE O');
  await expect(page.locator('#routelab')).toHaveText('1 Region', {
    timeout: 5_000,
  });
  const box = await page.locator('#map').boundingBox();
  if (!box) throw new Error('Karte nicht messbar');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.down('Shift');
  await expect(page.locator('#routelab')).toHaveText('1 +1 Region', {
    timeout: 5_000,
  });
  await page.keyboard.up('Shift');
  expect(errors).toEqual([]);
});

test('React-Prompt: Shift-Klick auf Treffer springt', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openTiny(page);

  await page.locator('#routeinput').fill('/Testheim');
  await expect(page.locator('#promptsearchwrap')).toBeVisible({
    timeout: 5_000,
  });
  await page
    .locator('#promptsearch li', { hasText: 'Testheim' })
    .first()
    .click({ modifiers: ['Shift'] });
  await expect(page.locator('#promptsearchwrap')).toBeHidden();
  await expect(page.locator('#status')).toContainText('Testheim', {
    timeout: 5_000,
  });
  await expect(page.locator('#routeinput')).toHaveValue('/Testheim');
  expect(errors).toEqual([]);
});

test('React-Prompt: Trefferklick schließt die Liste nicht per Blur', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openTiny(page);

  await page.locator('#routeinput').fill('/Testheim');
  await expect(page.locator('#promptsearchwrap')).toBeVisible({
    timeout: 5_000,
  });
  await page
    .locator('#promptsearch li', { hasText: 'Testheim' })
    .first()
    .click();
  // Der Blur-Close läuft nach 150 ms; der Pick darf ihn nicht auslösen.
  await page.waitForTimeout(250);
  await expect(page.locator('#promptsearchwrap')).toBeVisible();
  expect(errors).toEqual([]);
});

test('React-Prompt: nur die aktive Suchzeile rechnet Distanz', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openTiny(page);

  await page.locator('#routeinput').fill('/Testheim');
  await expect(page.locator('#promptsearchwrap')).toBeVisible({
    timeout: 5_000,
  });
  await page.locator('#routeinput').press('Shift+Enter');
  await expect(page.locator('#status')).toContainText('Testheim', {
    timeout: 5_000,
  });

  await page.locator('#routeinput').fill('/nd');
  await expect(page.locator('#promptsearchwrap')).toBeVisible({
    timeout: 5_000,
  });
  const rows = page.locator('#promptsearch li');
  await expect(rows.nth(0).locator('.kind')).toContainText('1 Hex');
  await expect(rows.nth(1).locator('.kind')).not.toContainText('Hex');

  await page.locator('#routeinput').press('ArrowDown');
  await expect(rows.nth(1).locator('.kind')).toContainText('Hex');
  await expect(rows.nth(0).locator('.kind')).not.toContainText('Hex');
  expect(errors).toEqual([]);
});
