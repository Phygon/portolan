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
  await expect(page.locator('#forget')).toBeHidden();
  // Lucide hat die <i data-lucide>-Platzhalter in SVGs getauscht.
  await expect(page.locator('#topbar svg.lucide').first()).toBeVisible();
  expect(
    await page.locator('i[data-lucide]').count(),
    'Platzhalter übrig',
  ).toBe(0);

  // tiny.cr über den Datei-Picker laden (derselbe Pfad wie der Drop).
  await page.locator('#file').setInputFiles(resolve('test/fixtures/tiny.cr'));

  // Nach dem Parsen: Die Sidebar nennt Regionen, „Schließen" wird aktiviert.
  await expect(page.locator('#reportmeta')).toContainText('Regionen', {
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
    'Insel Test · (0,0)',
  );
  // the `Region` type prefix is gone — the swatch and row colour carry it
  await expect(page.locator('#promptsearch li').first()).not.toContainText(
    'Region',
  );
  await expect(page.locator('#promptsearch .hl').first()).toHaveText('Test');
  // die Hint-Zeile sitzt fest unter der Scroll-Liste, nicht am Listenende
  await expect(page.locator('#promptsearchwrap .hint')).toContainText('Esc');
  // ohne Auswahl lehnt Enter ab: die Box flasht rot, die Liste bleibt offen
  // und die Zeile bleibt — gesprungen wird nur noch mit Shift+Enter
  await page.locator('#routeinput').press('Enter');
  expect(
    await page
      .locator('#promptbox')
      .evaluate((el) => el.classList.contains('flash-error')),
  ).toBe(true);
  await expect(page.locator('#promptsearch')).toBeVisible();
  await expect(page.locator('#routeinput')).toHaveValue('/test');

  // auch ohne Treffer („keine Treffer“) flasht Enter ohne Auswahl — Stille
  // wäre ratlos
  await page.locator('#routeinput').fill('/qqqqqq');
  await expect(page.locator('#promptsearch .none')).toBeVisible();
  await page.locator('#routeinput').press('Enter');
  expect(
    await page
      .locator('#promptbox')
      .evaluate((el) => el.classList.contains('flash-error')),
  ).toBe(true);

  // ein / in einer Rechnung ist kein Trigger: „12/2“ rechnet, keine Box
  await page.locator('#routeinput').fill('12/2');
  await expect(page.locator('#promptsearch')).toBeHidden();
  await expect(page.locator('#routelab')).toHaveText('6', { timeout: 5_000 });

  expect(errors, `uncaught errors: ${errors.join(' | ')}`).toEqual([]);
});

test('Suche: Enter hängt den Weg an, Shift+Enter springt zur Region', async ({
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

  // Shift+Enter springt zu Testheim und wählt es — der Startpunkt für die
  // späteren Anfüge; Enter ohne Auswahl flasht inzwischen nur noch
  await page.locator('#routeinput').fill('/Testheim');
  await expect(page.locator('#promptsearchwrap')).toBeVisible({
    timeout: 5_000,
  });
  await page.locator('#routeinput').press('Shift+Enter');
  await expect(page.locator('#status')).toContainText('Testheim');

  // Shift+Enter springt zum Treffer: Status nennt die Region, die Zeile
  // bleibt stehen (die Liste pausiert, statt sie zu löschen)
  await page.locator('#routeinput').fill('/Festland');
  await expect(page.locator('#promptsearchwrap')).toBeVisible({
    timeout: 5_000,
  });
  await page.locator('#routeinput').press('Shift+Enter');
  await expect(page.locator('#status')).toContainText('Festland');
  await expect(page.locator('#routeinput')).toHaveValue('/Festland');

  // ohne Landverbindung fällt der angehängte Weg automatisch auf den Seeweg
  // zurück (Untergrund liegt hinter leerem Ozean): die Zeile bekommt die
  // Richtungs-Tokens mit Leerzeichen am Ende
  await page.locator('#routeinput').fill('ROUTE /Untergrund');
  await expect(page.locator('#promptsearchwrap')).toBeVisible({
    timeout: 5_000,
  });
  await page.locator('#routeinput').press('Enter');
  await expect(page.locator('#routeinput')).toHaveValue(/^ROUTE \S+ \S+ $/);

  expect(errors, `uncaught errors: ${errors.join(' | ')}`).toEqual([]);
});

test('Taschenrechner: Enter speichert die Antwort als ans, Variablen folgen der Auswahl', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/');
  await page.locator('#file').setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#promptbox')).toBeVisible({ timeout: 15_000 });

  // ohne Auswahl ist x nicht gesetzt
  await page.locator('#routeinput').fill('x+1');
  await expect(page.locator('#routelab')).toContainText('nicht gesetzt', {
    timeout: 5_000,
  });
  // Enter auf einem Fehler flasht die Box
  await page.locator('#routeinput').press('Enter');
  await expect(page.locator('#promptbox')).toHaveClass(/flash-error/);

  // Enter committet: die Antwort wird ans, Zeile und Chip leer — das
  // Antwort-Fädchen trägt sie weiter
  await page.locator('#routeinput').fill('1+2');
  await page.locator('#routeinput').press('Enter');
  await expect(page.locator('#routeinput')).toHaveValue('');
  await expect(page.locator('#routelab')).toHaveText('');
  // das Badge weicht dem Fokus: wer tippt, braucht den Hotkey-Tipp nicht mehr
  await expect(page.locator('#promptbox kbd')).toHaveCSS('opacity', '0');

  // der Antwort-Stapel über der Pill: Formel = Wert, Klick setzt sie zurück
  await expect(page.locator('#ansline button')).toHaveText(['1+2 = 3']);
  // er sieht aus wie ein Label, ist aber ein Button — der Zeiger sagt es
  await expect(page.locator('#ansline button')).toHaveCSS('cursor', 'pointer');
  await page.locator('#ansline button').click();
  await expect(page.locator('#routeinput')).toHaveValue('1+2');

  // unbestätigte Zwischenschritte ändern ans nicht: beide Formeln rechnen
  // gegen dieselbe gespeicherte Antwort
  await page.locator('#routeinput').fill('ans*2');
  await expect(page.locator('#routelab')).toHaveText('6', { timeout: 5_000 });
  await page.locator('#routeinput').fill('ans*3');
  await expect(page.locator('#routelab')).toHaveText('9', { timeout: 5_000 });
  await page.locator('#routeinput').press('Enter');
  await expect(page.locator('#routelab')).toHaveText('');
  await expect(page.locator('#routeinput')).toHaveValue('');
  await page.locator('#routeinput').fill('ans+1');
  await expect(page.locator('#routelab')).toHaveText('10', { timeout: 5_000 });

  // Enter auf einer Route-Zeile: die Schrittzahl wird ans, Zeile und Pfeile weg
  await page.locator('#routeinput').fill('route o o');
  await page.locator('#routeinput').press('Enter');
  await expect(page.locator('#routeinput')).toHaveValue('');
  await expect(page.locator('#routelab')).toHaveText('');
  await expect(page.locator('#ansline button').last()).toHaveText(
    'route o o = 2',
  );
  await page.locator('#routeinput').fill('ans*3');
  await expect(page.locator('#routelab')).toHaveText('6', { timeout: 5_000 });

  // nach der Auswahl stehen die Variablen: Testheim liegt auf (0,0) —
  // Shift+Enter wählt es (Enter ohne Auswahl flasht nur noch)
  await page.locator('#routeinput').fill('/Testheim');
  await page.locator('#routeinput').press('Shift+Enter');
  await page.locator('#routeinput').fill('x+1');
  await expect(page.locator('#routelab')).toHaveText('1', { timeout: 5_000 });

  // eine Route mit unbekanntem Token committet Enter nicht: Zeile bleibt
  await page.locator('#routeinput').fill('route o o KÄSE');
  await expect(page.locator('#routelab')).toContainText('unbekannt', {
    timeout: 5_000,
  });
  await page.locator('#routeinput').press('Enter');
  await expect(page.locator('#routeinput')).toHaveValue('route o o KÄSE');
  await expect(page.locator('#promptbox')).toHaveClass(/flash-error/);

  // ↑/↓ laufen durch die committeten Zeilen; Esc stellt den Draft wieder her
  await page.locator('#routeinput').fill('draft text');
  await page.locator('#routeinput').press('ArrowUp');
  await expect(page.locator('#routeinput')).toHaveValue('route o o');
  await page.locator('#routeinput').press('ArrowUp');
  await expect(page.locator('#routeinput')).toHaveValue('ans*3');
  await page.locator('#routeinput').press('Escape');
  await expect(page.locator('#routeinput')).toHaveValue('draft text');
  // ↓ über das Ende stellt den Draft wieder her
  await page.locator('#routeinput').fill('');
  await page.locator('#routeinput').press('ArrowUp');
  await expect(page.locator('#routeinput')).toHaveValue('route o o');
  await page.locator('#routeinput').press('ArrowDown');
  await expect(page.locator('#routeinput')).toHaveValue('');

  // die Fehler-Markierung eines Drafts bleibt beim Blättern nicht hängen:
  // ↑ reparst die Zeile sofort, die Pille verschwindet mit ihr
  await page.locator('#routeinput').fill('1+KÄSE');
  await expect(page.locator('#routehl .bad')).toHaveCount(1);
  await page.locator('#routeinput').press('ArrowUp');
  await expect(page.locator('#routeinput')).toHaveValue('route o o');
  await expect(page.locator('#routehl .bad')).toHaveCount(0);
  // und zurück zum Fehler-Draft: die Pille kommt sofort wieder
  await page.locator('#routeinput').press('Escape');
  await expect(page.locator('#routehl .bad')).toHaveCount(1);

  // unvollständige Zeilen pillen nichts („1+“ ist Tippen, kein Irrtum) —
  // Enter blockiert und flasht aber weiterhin
  await page.locator('#routeinput').fill('1+');
  await page.locator('#routeinput').press('Enter');
  await expect(page.locator('#routehl .bad')).toHaveCount(0);
  await expect(page.locator('#routeinput')).toHaveValue('1+');
  await expect(page.locator('#promptbox')).toHaveClass(/flash-error/);

  // Enter auf leerer Zeile leert das Antwort-Fädchen — kein Fehler, kein Blinken
  await page.locator('#routeinput').fill('');
  await page.locator('#routeinput').press('Enter');
  await expect(page.locator('#ansline')).toBeHidden();
  await expect(page.locator('#promptbox')).not.toHaveClass(/flash-error/);

  expect(errors, `uncaught errors: ${errors.join(' | ')}`).toEqual([]);
});

test('Taschenrechner: REGION.<Attribut rechnet mit CR-Werten der Auswahl', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/');
  await page.locator('#file').setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#promptbox')).toBeVisible({ timeout: 15_000 });

  // ohne Auswahl sagt REGION, was fehlt
  await page.locator('#routeinput').fill('REGION.Bauern');
  await expect(page.locator('#routelab')).toContainText('nicht gesetzt', {
    timeout: 5_000,
  });

  // Testheim (0,0) wählen — seine CR-Tags stehen dem Rechner offen
  await page.locator('#routeinput').fill('/Testheim');
  await page.locator('#routeinput').press('Shift+Enter');
  await page.locator('#routeinput').fill('REGION.Bauern');
  await expect(page.locator('#routelab')).toHaveText('6000', {
    timeout: 5_000,
  });

  // das Vorlage-Beispiel: Multiplikation bindet stärker als Addition
  await page.locator('#routeinput').fill('REGION.Bauern + REGION.Silber*10');
  await expect(page.locator('#routelab')).toHaveText('8500', {
    timeout: 5_000,
  });

  // Koordinaten greifen auf beliebige Regionen der aktuellen Ebene zu
  await page.locator('#routeinput').fill('REGION[0,0].Bauern');
  await expect(page.locator('#routelab')).toHaveText('6000', {
    timeout: 5_000,
  });
  // Festland (-1,0) gibt es, seine Tags sind leer
  await page.locator('#routeinput').fill('REGION[-1,0].Bauern');
  await expect(page.locator('#routelab')).toContainText('in Region -1,0', {
    timeout: 5_000,
  });
  await page.locator('#routeinput').fill('REGION[99,99].Bauern');
  await expect(page.locator('#routelab')).toContainText('nicht gefunden', {
    timeout: 5_000,
  });
  // der dritte Index zielt auf eine konkrete Ebene — Tiefenweg liegt auf 7
  await page.locator('#routeinput').fill('REGION[2,2,7].Bauern');
  await expect(page.locator('#routelab')).toHaveText('5', { timeout: 5_000 });
  await page.locator('#routeinput').fill('REGION[2,2,0].Bauern');
  await expect(page.locator('#routelab')).toContainText(
    'Ebene 0 nicht gefunden',
    {
      timeout: 5_000,
    },
  );

  // unbekannte Attribute pillen das Attribut, nicht den ganzen Pfad
  await page.locator('#routeinput').fill('REGION.Käse');
  await expect(page.locator('#routelab')).toContainText(
    'Unbekanntes Attribut',
    { timeout: 5_000 },
  );
  await expect(page.locator('#routehl .bad')).toHaveCount(1);

  expect(errors, `uncaught errors: ${errors.join(' | ')}`).toEqual([]);
});

test('Taschenrechner: REGION. ergänzt die Attribute der Auswahl', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/');
  await page.locator('#file').setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#promptbox')).toBeVisible({ timeout: 15_000 });

  // Testheim wählen — seine Tags stehen zur Vervollständigung bereit
  await page.locator('#routeinput').fill('/Testheim');
  await page.locator('#routeinput').press('Shift+Enter');

  // `REGION.` öffnet die Liste mit allen Werten der Auswahl
  await page.locator('#routeinput').fill('REGION.');
  await expect(page.locator('#prompthelpwrap')).toBeVisible();
  await expect(page.locator('#prompthelp .name')).toHaveText([
    'id',
    'Bauern',
    'Silber',
  ]);
  await expect(page.locator('#prompthelp .kind').first()).toHaveText('= 1');

  // Tippen filtert — wie der Lookup selbst case- und umlaut-insensitiv
  await page.locator('#routeinput').fill('REGION.Ba');
  await expect(page.locator('#prompthelp .name')).toHaveText(['Bauern']);

  // Enter übernimmt das Attribut; der Rest der Zeile bleibt
  await page.locator('#routeinput').fill('REGION.Ba+1');
  await page.locator('#routeinput').press('Enter');
  await expect(page.locator('#routeinput')).toHaveValue('REGION.Bauern+1');
  await expect(page.locator('#routelab')).toHaveText('6001', {
    timeout: 5_000,
  });

  // ein fertiges Attribut vervollständigt nichts mehr — Enter rechnet
  await page.locator('#routeinput').fill('REGION.Bauern');
  await expect(page.locator('#prompthelpwrap')).toBeHidden();
  await page.locator('#routeinput').press('Enter');
  await expect(page.locator('#routeinput')).toHaveValue('');
  await expect(page.locator('#ansline button').last()).toHaveText(
    'REGION.Bauern = 6000',
  );

  // Esc wirft die Liste weg und hält die Zeile
  await page.locator('#routeinput').fill('REGION.Ba');
  await expect(page.locator('#prompthelpwrap')).toBeVisible();
  await page.locator('#routeinput').press('Escape');
  await expect(page.locator('#prompthelpwrap')).toBeHidden();
  await expect(page.locator('#routeinput')).toHaveValue('REGION.Ba');

  // der REGION-Pick aus dem `$`-Sheet landet als `REGION.` — die
  // Attributliste klappt über den Reparse auf, ohne dass erst getippt wird
  await page.locator('#routeinput').fill('$REGION');
  await expect(page.locator('#prompthelp li')).toHaveCount(1);
  await page.locator('#routeinput').press('Enter');
  await expect(page.locator('#routeinput')).toHaveValue('REGION.');
  await expect(page.locator('#prompthelp .name')).toHaveText([
    'id',
    'Bauern',
    'Silber',
  ]);

  expect(errors, `uncaught errors: ${errors.join(' | ')}`).toEqual([]);
});

test('$-Cheatheet: Liste der Funktionen & Variablen, Enter fügt ein', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/');
  await page.locator('#file').setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#promptbox')).toBeVisible({ timeout: 15_000 });

  // `$sq` filtert auf sqrt — Enter ersetzt das Token durch `sqrt(`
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

  // `$` wirkt auch mitten in einer Formel: der letzte `$` ist das Token,
  // Enter ersetzt nur ihn — die Einfügung landet mitten im Rechnungsausdruck
  await page.locator('#routeinput').fill('1+$sq');
  await expect(page.locator('#prompthelpwrap')).toBeVisible();
  await page.locator('#routeinput').press('Enter');
  await expect(page.locator('#routeinput')).toHaveValue('1+sqrt(');
  await page.locator('#routeinput').type('4)');
  await expect(page.locator('#routelab')).toHaveText('3', { timeout: 5_000 }); // 1+2
  await page.locator('#routeinput').press('Enter');
  await expect(page.locator('#routeinput')).toHaveValue('');

  // `$` filtert wie `/ ritus`: Leerzeichen nach dem Token zählen nicht —
  // `$ ans` findet die eine Zeile ans
  await page.locator('#routeinput').fill('$ ans');
  await expect(page.locator('#prompthelpwrap')).toBeVisible();
  await expect(page.locator('#prompthelp li')).toHaveCount(1);
  await expect(page.locator('#prompthelp .name').first()).toHaveText('ans');

  // ein einsames `$` zeigt das ganze Blättchen — Variablen mit Erklärung
  // und Live-Wert, Esc wirft das Token weg und schließt
  await page.locator('#routeinput').fill('$');
  await expect(page.locator('#prompthelpwrap')).toBeVisible();
  await expect(page.locator('#prompthelp li')).toHaveCount(21); // 4 Variablen + REGION + 14 Funktionen + 2 Konstanten
  await expect(page.locator('#prompthelp li').first()).toContainText(
    'letzte Antwort = 3',
  );
  await expect(page.locator('#prompthelp li').nth(1)).toContainText(
    'X der Auswahl — ohne Auswahl',
  );
  await page.locator('#routeinput').press('Escape');
  await expect(page.locator('#routeinput')).toHaveValue('');
  await expect(page.locator('#prompthelpwrap')).toBeHidden();

  // Klicks auf die Karte schließen die Liste — und halten sie zu: der
  // Re-Anchor der Auswahl reparsed die Zeile, darf das offene Feld aber
  // nicht wieder hochklappen lassen (dasselbe gilt für die Regionssuche)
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

  // das Rechner-Glyph öffnet dasselbe Blättchen über der Zeile (Browse-Modus):
  // ein Klickfügt an der Cursor-Position ein, Esc schließt ohne Spur
  await page.locator('#routeinput').fill('1+');
  await page.locator('#promptmode [data-mode="expr"]').click();
  await expect(page.locator('#prompthelpwrap')).toBeVisible();
  await page.locator('#prompthelp li', { hasText: /^pi/ }).first().click();
  await expect(page.locator('#routeinput')).toHaveValue('1+pi');
  await expect(page.locator('#prompthelpwrap')).toBeHidden();
  await expect(page.locator('#routelab')).toContainText('4.14', {
    timeout: 5_000,
  });

  expect(errors, `uncaught errors: ${errors.join(' | ')}`).toEqual([]);
});

test('Schließen nimmt die Karte vom Schirm, behält sie in der Bibliothek', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('#file').setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#forget')).toBeEnabled({ timeout: 15_000 });

  await page.locator('#mapsbtn').click();
  await page.locator('#forget').click();
  await expect(page.locator('#status')).toHaveText('keine Karte geladen');
  await expect(page.locator('#forget')).toBeDisabled();
  await expect(page.locator('#forget')).toBeHidden();

  // nur vom Schirm weg — die Bibliothek führt die Karte weiter; das Popover bleibt offen
  await expect(page.locator('#mapspanel [data-map]')).toHaveCount(1);

  // und ein Neustart fällt nicht automatisch darauf zurück
  await page.reload();
  await expect(page.locator('#status')).toHaveText('keine Karte geladen');
});

test('Karten-Popover listet, schaltet um und schließt', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/');
  await page.locator('#file').setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#forget')).toBeEnabled({ timeout: 15_000 });
  // Das Merken läuft nach dem ersten Paint: kurz warten, damit der Write done ist.
  await page.waitForTimeout(500);

  // Das geöffnete Popover aktualisiert sich, wenn die zweite Karte gemerkt wird.
  await page.locator('#mapsbtn').click();
  const panel = page.locator('#mapspanel');
  await expect(panel.locator('[data-map]')).toHaveCount(1);

  // Zweite Karte laden: beide liegen jetzt in der Bibliothek.
  await page.locator('#file').setInputFiles(resolve('test/fixtures/tiny2.cr'));
  await expect(page.locator('#reportmeta')).toContainText('Runde 43', {
    timeout: 15_000,
  });
  await expect(panel.locator('[data-map]')).toHaveCount(2);

  // Popover: beide Karten, die offene markiert; die Zeile nennt Regionen und
  // Runde vor der Größe.
  await expect(panel.locator('[data-map="tiny.cr#42"]')).toContainText(
    '8 Regionen · Runde 42',
  );
  await expect(panel.locator('[data-map="tiny.cr#42"]')).toContainText('KB');
  await expect(
    panel.locator('[data-map="tiny2.cr#43"]').locator('button').first(),
  ).toHaveClass(/text-accent/);

  // Umschalten auf tiny.cr: die Zeile markiert sich als offen, tiny2 bleibt gemerkt.
  // (Über die Status-Zeile nicht prüfbar: die Maus liegt beim Umschalten über der
  // Karte, und die Zeile gehört dann dem Hover-Text.)
  await panel
    .locator('[data-map="tiny.cr#42"]')
    .locator('button')
    .first()
    .click();
  await page.locator('#mapsbtn').click();
  await expect(panel.locator('[data-map]')).toHaveCount(2);
  await expect(
    panel.locator('[data-map="tiny.cr#42"]').locator('button').first(),
  ).toHaveClass(/text-accent/);

  // tiny2.cr über das Mülleimersymbol löschen: aus der Liste weg,
  // tiny.cr#42 bleibt die offene.
  await expect(
    panel.locator(
      '[data-map="tiny2.cr#43"] button[aria-label="tiny2.cr löschen"] svg',
    ),
  ).toHaveCount(1);
  await panel
    .locator('[data-map="tiny2.cr#43"]')
    .locator('button[aria-label="tiny2.cr löschen"]')
    .click();
  await expect(panel.locator('[data-map]')).toHaveCount(1);
  await expect(panel.locator('[data-map]')).toHaveAttribute(
    'data-map',
    'tiny.cr#42',
  );

  // Die offene Karte über „Schließen" vom Schirm nehmen — die Bibliothek
  // behält sie (gelöscht wird nur über das Mülleimersymbol in der Zeile).
  await page.locator('#forget').click();
  await expect(page.locator('#status')).toHaveText('keine Karte geladen');
  await expect(panel.locator('[data-map="tiny.cr#42"]')).toHaveCount(1);

  expect(errors, `uncaught errors: ${errors.join(' | ')}`).toEqual([]);
});

test('/name in einer Route-Zeile wird aufgelöst', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('/');
  await page.locator('#file').setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#forget')).toBeEnabled({ timeout: 15_000 });
  await page.locator('#routeinput').fill('/Testheim');
  await page.locator('#routeinput').press('Shift+Enter');

  // der Name mitten in der Route öffnet dieselbe Liste; die Zeile wartet —
  // der Token ist Suche, kein Fehler: keine Pille, kein roter Chip
  await page.locator('#routeinput').fill('ROUTE /Festland');
  await expect(page.locator('#promptsearchwrap')).toBeVisible({
    timeout: 5_000,
  });
  await expect(page.locator('#routeinput')).toHaveValue('ROUTE /Festland');
  await expect(page.locator('#routelab')).not.toContainText('unbekannt');

  // Enter fügt den Weg wie bei Shift+Click in die Zeile ein — mit
  // Leerzeichen am Ende, damit man direkt weiterchreiben kann
  await page.locator('#routeinput').press('Enter');
  await expect(page.locator('#routeinput')).toHaveValue('ROUTE W ');
  await expect(page.locator('#promptsearchwrap')).toBeHidden();

  // der nächste Enter committet: ans = 1 Schritt, Fädchen nennt die Zeile
  await page.locator('#routeinput').press('Enter');
  await expect(page.locator('#routeinput')).toHaveValue('');
  await expect(page.locator('#ansline button').last()).toHaveText(
    'ROUTE W = 1',
  );

  // eine führende /-Zeile: Enter ersetzt die Suchanfrage durch die Route
  await page.locator('#routeinput').fill('/Festland');
  await expect(page.locator('#promptsearchwrap')).toBeVisible({
    timeout: 5_000,
  });
  await page.locator('#routeinput').press('Enter');
  await expect(page.locator('#routeinput')).toHaveValue('ROUTE W ');

  expect(errors, `uncaught errors: ${errors.join(' | ')}`).toEqual([]);
});

test('Rechtsklick auf eine Region öffnet das Kopiermenü', async ({ page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/');
  await page.locator('#file').setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#forget')).toBeEnabled({ timeout: 15_000 });

  // Testheim per Suche anwählen und ans Zentrum fliegen — damit sitzt der
  // Rechtsklick deterministisch auf einer bekannten Region (0,0).
  await page.locator('#routeinput').fill('/Testheim');
  await expect(page.locator('#promptsearchwrap')).toBeVisible({
    timeout: 5_000,
  });
  await page.locator('#routeinput').press('Shift+Enter');
  await expect(page.locator('#status')).toContainText('Testheim', {
    timeout: 5_000,
  });
  // der Flug zur Region animiert ~320 ms — erst danach sitzt Testheim
  // sicher im Canvas-Zentrum
  await page.waitForTimeout(600);

  const box = await page.locator('#map').boundingBox();
  const cx = (box?.width ?? 0) / 2;
  const cy = (box?.height ?? 0) / 2;
  const detailBefore = await page.locator('#detail').textContent();

  await page
    .locator('#map')
    .click({ button: 'right', position: { x: cx, y: cy } });

  const menu = page.locator('#ctxmenu');
  await expect(menu).toBeVisible();
  // Koordinaten, Name, Terrain, Insel — alle vier Felder hat Testheim
  await expect(menu.locator('button')).toHaveCount(4);
  await expect(
    menu.locator('button', { hasText: 'Koordinaten' }),
  ).toContainText('0,0');
  await expect(menu.locator('button', { hasText: 'Insel' })).toContainText(
    'Test',
  );

  // Rechtsklick ändert die Selektion nicht (csmapfx: popuppt, selektiert nie)
  expect(await page.locator('#detail').textContent()).toBe(detailBefore);

  // Koordinaten copyen — im csmapfx-Format „x,y“, ohne Klammern
  await menu.locator('button', { hasText: 'Koordinaten' }).click();
  await expect(menu).toBeHidden();
  await expect(page.locator('#status')).toContainText('Koordinaten kopiert');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('0,0');

  // Esc schließt das Menü wieder
  await page
    .locator('#map')
    .click({ button: 'right', position: { x: cx, y: cy } });
  await expect(menu).toBeVisible();
  await page.locator('body').press('Escape');
  await expect(menu).toBeHidden();
});

test('Such-Popover zeigt Wegdistanz, Chip trägt das Delta', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('#file').setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#forget')).toBeEnabled({ timeout: 15_000 });

  // Festland anwählen und ans Zentrum springen (Anker für die Distanzen).
  await page.locator('#routeinput').fill('/Festland');
  await expect(page.locator('#promptsearchwrap')).toBeVisible({
    timeout: 5_000,
  });
  await page.locator('#routeinput').press('Shift+Enter');
  await expect(page.locator('#status')).toContainText('Festland', {
    timeout: 5_000,
  });

  // Suchzeile: der Chip hat keine Basis und zeigt nur das Delta —
  // Festland → Testheim ist ein Hex (Einzahl: „+1 Region“).
  await page.locator('#routeinput').fill('/Testheim');
  await expect(page.locator('#promptsearchwrap')).toBeVisible({
    timeout: 5_000,
  });
  await expect(page.locator('#routelab')).toHaveText('+1 Region');
  await expect(
    page.locator('#promptsearch li', { hasText: 'Testheim' }).first(),
  ).toContainText('1 Hex');

  // Route-Zeile mit /name-Token: drei Schritte enden auf (2,0), die Vorschau
  // läuft vom Zeilenende — Chip „3 +2 Regionen“, Zeile „2 Hex“.
  await page.locator('#routeinput').fill('ROUTE O O O /Testheim');
  await expect(page.locator('#promptsearchwrap')).toBeVisible({
    timeout: 5_000,
  });
  await expect(page.locator('#routelab')).toHaveText('3 +2 Regionen');
  await expect(
    page.locator('#promptsearch li', { hasText: 'Testheim' }).first(),
  ).toContainText('2 Hex');
});

test('Shift+Hover trägt das Delta im Chip (einheitlich zur Popover-Vorschau)', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('#file').setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#forget')).toBeEnabled({ timeout: 15_000 });

  // Testheim ans Zentrum springen — Auswahl und Mitte sind dasselbe Hex.
  await page.locator('#routeinput').fill('/Testheim');
  await expect(page.locator('#promptsearchwrap')).toBeVisible({
    timeout: 5_000,
  });
  await page.locator('#routeinput').press('Shift+Enter');
  await expect(page.locator('#status')).toContainText('Testheim', {
    timeout: 5_000,
  });
  await page.waitForTimeout(600); // der Flug animiert ~320 ms

  // „ROUTE O“: ein Schritt von Testheim (0,0) nach (1,0); das Zeilenende ist
  // der Anker. Noch keine Vorschau — der Chip nennt nur die Schritte.
  await page.locator('#routeinput').fill('ROUTE O');
  await expect(page.locator('#routelab')).toHaveText('1 Region', {
    timeout: 5_000,
  });

  // Zeiger ins Zentrum (= Testheim), Shift halten: die Vorschau läuft vom
  // Zeilenende (1,0) — ein Hex — und der Chip hängt „+1 Region“ an.
  const box = await page.locator('#map').boundingBox();
  await page.mouse.move(
    (box?.x ?? 0) + (box?.width ?? 0) / 2,
    (box?.y ?? 0) + (box?.height ?? 0) / 2,
  );
  await page.keyboard.down('Shift');
  await expect(page.locator('#routelab')).toHaveText('1 +1 Region', {
    timeout: 5_000,
  });
  await page.keyboard.up('Shift');
});

test('Shift-Klick auf einen Treffer springt zur Region (wie Shift+Enter)', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('#file').setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#forget')).toBeEnabled({ timeout: 15_000 });

  await page.locator('#routeinput').fill('/Testheim');
  await expect(page.locator('#promptsearchwrap')).toBeVisible({
    timeout: 5_000,
  });

  // Shift-Klick springt: die Zeile bleibt (=Suche pausiert), die Auswahl wird
  // Testheim, das Popover schließt — ein normaler Klick würde den Weg anhängen.
  await page
    .locator('#promptsearch li', { hasText: 'Testheim' })
    .first()
    .click({ modifiers: ['Shift'] });
  await expect(page.locator('#promptsearchwrap')).toBeHidden();
  await expect(page.locator('#status')).toContainText('Testheim', {
    timeout: 5_000,
  });
  await expect(page.locator('#routeinput')).toHaveValue('/Testheim');
});

test('Klick auf einen Treffer löst kein Blur-Close aus (Popover bleibt, wenn der Pick nicht schließt)', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('#file').setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#forget')).toBeEnabled({ timeout: 15_000 });

  // Ohne Auswahl flash-t ein Klick die Box (kein Anker) und schließt nicht —
  // das Popover bleibt offen. Der Blur-Handler (der beim Klick aus dem Feld
  // nach 150 ms schließt) darf es nicht zusperren: ein Zeilenklick ist ein
  // Pick, kein Klick „away“.
  await page.locator('#routeinput').fill('/Testheim');
  await expect(page.locator('#promptsearchwrap')).toBeVisible({
    timeout: 5_000,
  });
  await page
    .locator('#promptsearch li', { hasText: 'Testheim' })
    .first()
    .click();
  await page.waitForTimeout(250); // > die 150 ms Blur-Verzögerung
  await expect(page.locator('#promptsearchwrap')).toBeVisible();
});

test('Nur die active-Zeile rechnet die Wegdistanz; ↑/↓ verschiebt sie (nicht alle Zeilen)', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('#file').setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#forget')).toBeEnabled({ timeout: 15_000 });

  // Anker: Testheim anwählen (routeStart = die Auswahl, keine Route-Zeile).
  await page.locator('#routeinput').fill('/Testheim');
  await expect(page.locator('#promptsearchwrap')).toBeVisible({
    timeout: 5_000,
  });
  await page.locator('#routeinput').press('Shift+Enter');
  await expect(page.locator('#status')).toContainText('Testheim', {
    timeout: 5_000,
  });

  // „/nd" trifft die zwei benannten Regionen Festland und Untergrund (keine
  // Insel, kein Fuzzy-Treffer); Festland ist kürzer und steht daher zuerst.
  // Beide Zeilen sind Regionen — „Hex" steckt nur im Distanz-Suffix.
  await page.locator('#routeinput').fill('/nd');
  await expect(page.locator('#promptsearchwrap')).toBeVisible({
    timeout: 5_000,
  });
  const rows = page.locator('#promptsearch li');
  // Die active-Zeile (Festland) trägt die Distanz (Testheim→Festland = 1 Hex),
  // Untergrund (nicht active) nicht: eine Rechnung pro Render, nicht dreißig.
  await expect(rows.nth(0).locator('.kind')).toContainText('1 Hex');
  await expect(rows.nth(1).locator('.kind')).not.toContainText('Hex');

  // ↑/↓ verschiebt die einzelne Rechnung auf die neue active-Zeile.
  await page.locator('#routeinput').press('ArrowDown');
  await expect(rows.nth(1).locator('.kind')).toContainText('Hex');
  await expect(rows.nth(0).locator('.kind')).not.toContainText('Hex');
});

test('eine Neuladung öffnet die gemerkte Karte über die Binärdaten', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/');
  await page.locator('#file').setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#forget')).toBeEnabled({ timeout: 15_000 });
  // Das Merken läuft nach dem ersten Paint: kurz warten, damit der Write done ist.
  await page.waitForTimeout(500);

  // Neuladung: die Binärdaten werden ohne Worker-Parse zurückgeholt.
  await page.reload();
  await expect(page.locator('#reportmeta')).toContainText('Runde 42', {
    timeout: 15_000,
  });
  await expect(page.locator('#forget')).toBeEnabled();

  expect(errors, `uncaught errors: ${errors.join(' | ')}`).toEqual([]);
});

test('Schifffahrts-Overlays: der Hover-Text nennt Hafen, Leuchtturm und Konvois', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/');
  await page
    .locator('#file')
    .setInputFiles(resolve('test/fixtures/shipping.cr'));
  await expect(page.locator('#forget')).toBeEnabled({ timeout: 15_000 });

  const center = async (): Promise<{ x: number; y: number }> => {
    const box = await page.locator('#map').boundingBox();
    return {
      x: (box?.x ?? 0) + (box?.width ?? 0) / 2,
      y: (box?.y ?? 0) + (box?.height ?? 0) / 2,
    };
  };

  // Bauhafen (2,1): Hafen im Bau + wirksamer Leuchtturm Größe 100.
  await page.locator('#routeinput').fill('/Bauhafen');
  await page.locator('#routeinput').press('Shift+Enter');
  await expect(page.locator('#status')).toContainText('Bauhafen', {
    timeout: 5_000,
  });
  await page.waitForTimeout(600); // der Flug animiert ~320 ms
  const c1 = await center();
  await page.mouse.move(c1.x, c1.y);
  await expect(page.locator('#status')).toContainText(
    'Hafen im Bau (Größe 12)',
    { timeout: 5_000 },
  );
  await expect(page.locator('#status')).toContainText(
    'Leuchtturm (Größe 100, Radius 3)',
  );

  // Karavellestrom (3,0): ein Konvoi über siebzig Schiffe.
  await page.locator('#routeinput').fill('/Karavellestrom');
  await page.locator('#routeinput').press('Shift+Enter');
  await page.waitForTimeout(600);
  const c2 = await center();
  await page.mouse.move(c2.x, c2.y);
  await expect(page.locator('#status')).toContainText('Karavelle ×77', {
    timeout: 5_000,
  });

  expect(errors, `uncaught errors: ${errors.join(' | ')}`).toEqual([]);
});

test('Zonen zeichnen, beschriften, Reload, Zone+Label noch da', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/');
  await page.locator('#file').setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#forget')).toBeEnabled({ timeout: 15_000 });

  // Zonen-Werkzeug einschalten: das Panel erscheint, die Zählung ist leer.
  await page.locator('#zonetool').click();
  await expect(page.locator('#zonepanel')).toBeVisible();
  await expect(page.locator('#zonetool')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.locator('#zonecount')).toHaveText('');

  // Ein Drag auf der Karte zeichnet eine Zone: Druck setzt das Zentrum, der
  // Drag den Radius, der Loslassen bestätigt.
  const box = await page.locator('#map').boundingBox();
  const cx = (box?.x ?? 0) + (box?.width ?? 0) / 2;
  const cy = (box?.y ?? 0) + (box?.height ?? 0) / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 60, cy, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator('#zonecount')).toHaveText('1 Zone');

  // Die frische Zone ist gewählt, das Beschriftungsfeld übernimmt die
  // Tastatur (wie beim Pin); der Text steht in Liste und Feld.
  await expect(page.locator('#zonelabel')).toBeFocused();
  await page.locator('#zonelabel').fill('Leuchtfeuer');
  await expect(page.locator('#zonelist')).toContainText('Leuchtfeuer');

  // Cursor-Affordanz: über dem Mittel-Hex grab, über dem Zonenkörper und
  // über offener Karte default (der Körper zeichnet bei Drag eine neue Zone).
  const cursorOf = async (): Promise<string> =>
    page.locator('#map').evaluate((el) => (el as HTMLElement).style.cursor);
  await page.mouse.move(cx + 2, cy + 2);
  await expect.poll(cursorOf).toBe('grab');
  await page.mouse.move(cx + 40, cy);
  await expect.poll(cursorOf).toBe('');
  await page.mouse.move(cx + 240, cy + 120);
  await expect.poll(cursorOf).toBe('');

  // Reload: die App öffnet den Report über die Session wieder, und die Zone
  // kommt aus dem Zonen-Buch zurück.
  await page.reload();
  await expect(page.locator('#forget')).toBeEnabled({ timeout: 15_000 });
  await page.locator('#zonetool').click();
  await expect(page.locator('#zonecount')).toHaveText('1 Zone');
  await expect(page.locator('#zonelist')).toContainText('Leuchtfeuer');

  expect(errors, `uncaught errors: ${errors.join(' | ')}`).toEqual([]);
});

test('Über einer Zone zeichnen: Körper-Drag legt an, Klick wählt, Mittel-Hex verschiebt', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/');
  await page.locator('#file').setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#forget')).toBeEnabled({ timeout: 15_000 });

  const box = await page.locator('#map').boundingBox();
  const cx = (box?.x ?? 0) + (box?.width ?? 0) / 2;
  const cy = (box?.y ?? 0) + (box?.height ?? 0) / 2;
  const drag = async (x0: number, y0: number, x1: number, y1: number) => {
    await page.mouse.move(x0, y0);
    await page.mouse.down();
    await page.mouse.move(x1, y1, { steps: 5 });
    await page.mouse.up();
  };
  // Die Zonen-Mitten aus dem Buch: der ehrliche Maßstab für „verschoben“.
  const centers = async (): Promise<{ x: number; y: number }[]> =>
    page.evaluate(() => {
      const raw = localStorage.getItem('portolan.user-zones.v1');
      if (raw === null) return [];
      const book = JSON.parse(raw) as Record<
        string,
        { shape: { kind: string; center?: { x: number; y: number } } }[]
      >;
      return Object.values(book).flatMap((zs) =>
        zs.map((z) => z.shape.center ?? { x: Number.NaN, y: Number.NaN }),
      );
    });

  await page.locator('#zonetool').click();
  await drag(cx, cy, cx + 80, cy);
  await expect(page.locator('#zonecount')).toHaveText('1 Zone');

  // Klick auf den Zonenkörper wählt — er legt keine versehentliche Hex-Zone an.
  await page.mouse.click(cx + 40, cy);
  await expect(page.locator('#zonecount')).toHaveText('1 Zone');
  await expect(page.locator('#zonelabel')).toBeFocused();

  // Drag über den Körper einer bestehenden Zone zeichnet eine neue Zone
  // darüber — der eigentliche Wunsch: Zonen im Radius einer anderen.
  await drag(cx + 40, cy, cx + 40, cy + 50);
  await expect(page.locator('#zonecount')).toHaveText('2 Zonen');

  // Drag am Mittel-Hex der obersten Zone (B, gezeichnet bei cx+40) verschiebt
  // sie statt eine weitere anzulegen.
  const before = await centers();
  expect(before).toHaveLength(2);
  await drag(cx + 40, cy, cx + 100, cy + 60);
  await expect(page.locator('#zonecount')).toHaveText('2 Zonen');
  const after = await centers();
  expect(after).toHaveLength(2);
  expect(after[1]).not.toEqual(before[1]);
  expect(after[0]).toEqual(before[0]);

  expect(errors, `uncaught errors: ${errors.join(' | ')}`).toEqual([]);
});

test('Zonengröße per Griff am Rand ändern: radial wächst und schrumpft', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/');
  await page.locator('#file').setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#forget')).toBeEnabled({ timeout: 15_000 });

  const box = await page.locator('#map').boundingBox();
  const cx = (box?.x ?? 0) + (box?.width ?? 0) / 2;
  const cy = (box?.y ?? 0) + (box?.height ?? 0) / 2;
  const cursor = async (): Promise<string> =>
    page.locator('#map').evaluate((el) => (el as HTMLElement).style.cursor);
  const radiusInList = async (): Promise<number> => {
    const text =
      (await page.locator('#zonelist > div').first().textContent()) ?? '';
    const m = /Radius (\d+)/.exec(text);
    return m === null ? -1 : Number(m[1]);
  };
  // Der Griff ist der screen-konstante Punkt am östlichen Rand; der
  // ew-resize-Cursor markiert ihn. Östlich vom Zentrum absuchen.
  const findHandle = async (): Promise<number> => {
    for (let dx = 8; dx <= 480; dx += 8) {
      await page.mouse.move(cx + dx, cy);
      if ((await cursor()) === 'ew-resize') return cx + dx;
    }
    return -1;
  };

  await page.locator('#zonetool').click();
  // Eine Zone zeichnen: Drag ein Hex ostwärts.
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 70, cy, { steps: 4 });
  await page.mouse.up();
  await expect(page.locator('#zonecount')).toHaveText('1 Zone');
  const initial = await radiusInList();
  expect(initial, 'Zone ohne Radius in der Liste').toBeGreaterThanOrEqual(1);

  // Griff packen und nach außen ziehen: der Radius wächst.
  const handle = await findHandle();
  expect(handle, 'Resize-Griff nicht gefunden').toBeGreaterThan(0);
  await page.mouse.move(handle, cy);
  await page.mouse.down();
  await page.mouse.move(handle + 150, cy, { steps: 6 });
  await page.mouse.up();
  await expect.poll(radiusInList).toBeGreaterThan(initial);

  // Griff zurück mit ins Zentrum: schrumpft auf 0 und bleibt dort (Clamp) —
  // kleiner wird eine Zone nie.
  const handle2 = await findHandle();
  expect(
    handle2,
    'Resize-Griff nach dem Wachsen nicht gefunden',
  ).toBeGreaterThan(0);
  await page.mouse.move(handle2, cy);
  await page.mouse.down();
  await page.mouse.move(cx, cy, { steps: 8 });
  await page.mouse.up();
  await expect.poll(radiusInList).toBe(0);

  // Die Größe übersteht den Reload.
  await page.reload();
  await expect(page.locator('#forget')).toBeEnabled({ timeout: 15_000 });
  await page.locator('#zonetool').click();
  await expect(page.locator('#zonecount')).toHaveText('1 Zone');
  await expect.poll(radiusInList).toBe(0);

  expect(errors, `uncaught errors: ${errors.join(' | ')}`).toEqual([]);
});

test('ENTF löscht frische Zone und Pin — auch bei Fokus im Beschriftungsfeld', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/');
  await page.locator('#file').setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#forget')).toBeEnabled({ timeout: 15_000 });

  const box = await page.locator('#map').boundingBox();
  const cx = (box?.x ?? 0) + (box?.width ?? 0) / 2;
  const cy = (box?.y ?? 0) + (box?.height ?? 0) / 2;

  // Regression: die frische Zone hat den Fokus im Beschriftungsfeld — ENTF
  // löscht sie trotzdem, nicht erst nach einem Esc-Blur.
  await page.locator('#zonetool').click();
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 60, cy, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator('#zonecount')).toHaveText('1 Zone');
  await expect(page.locator('#zonelabel')).toBeFocused();
  await page.keyboard.press('Delete');
  await expect(page.locator('#zonecount')).toHaveText('');
  await expect(page.locator('#status')).toContainText('Zone gelöscht');

  // Gegenprobe: beschriftete Zone — die Taste editiert den Text, löscht
  // nicht.
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 60, cy, { steps: 5 });
  await page.mouse.up();
  await page.locator('#zonelabel').fill('Beobachtung');
  await page.keyboard.press('Delete');
  await expect(page.locator('#zonecount')).toHaveText('1 Zone');
  await expect(page.locator('#zonelist')).toContainText('Beobachtung');

  // Genauso der frische Pin: Klick setzt ihn, das Feld übernimmt den Fokus,
  // ENTF löscht ihn.
  await page.locator('#pintool').click();
  await page.mouse.click(cx + 120, cy + 60);
  await expect(page.locator('#pincount')).toHaveText('1 Pin');
  await expect(page.locator('#pinlabel')).toBeFocused();
  await page.keyboard.press('Delete');
  await expect(page.locator('#pincount')).toHaveText('');

  expect(errors, `uncaught errors: ${errors.join(' | ')}`).toEqual([]);
});

test('Pins setzen, beschriften, Reload, Pin+Label noch da', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/');
  await page.locator('#file').setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#forget')).toBeEnabled({ timeout: 15_000 });

  // Pin-Werkzeug einschalten: das Panel erscheint, die Zählung ist leer.
  await page.locator('#pintool').click();
  await expect(page.locator('#pinpanel')).toBeVisible();
  await expect(page.locator('#pintool')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.locator('#pincount')).toHaveText('');

  // Ein Klick auf die Karte setzt einen Pin auf den gedrückten Hex; der
  // frische Pin ist gewählt, das Beschriftungsfeld übernimmt die Tastatur.
  const box = await page.locator('#map').boundingBox();
  const cx = (box?.x ?? 0) + (box?.width ?? 0) / 2;
  const cy = (box?.y ?? 0) + (box?.height ?? 0) / 2;
  await page.mouse.click(cx, cy);
  await expect(page.locator('#pincount')).toHaveText('1 Pin');
  await expect(page.locator('#pinlabel')).toBeFocused();

  // Beschriftung eintippen: der Text steht in der Liste und im Feld.
  await page.locator('#pinlabel').fill('Fähre');
  await expect(page.locator('#pinlist')).toContainText('Fähre');

  // Regression: ein Klick auf einen bestehenden Pin wählt ihn auch im Panel
  // — Zeile und Beschriftungsfeld folgen, nicht nur der Ring auf der Karte.
  // Zweiter Pin woanders (Feld wird leer), dann zurück auf den ersten.
  await page.mouse.click(cx + 120, cy + 60);
  await expect(page.locator('#pincount')).toHaveText('2 Pins');
  await expect(page.locator('#pinlabel')).toHaveValue('');
  await page.mouse.click(cx, cy);
  await expect(page.locator('#pinlabel')).toHaveValue('Fähre');
  // Der Token steht allein (nicht als hover:-Variante), wenn die Zeile
  // wirklich gewählt ist.
  await expect(page.locator('#pinlist > div').first()).toHaveClass(
    /(^|\s)bg-control(\s|$)/,
  );

  // Cursor-Affordanz: über offener Karte default, über dem Pin grab, beim
  // Ziehen grabbing — und nach dem Loslassen folgt der Zeiger dem Hover.
  const cursorOf = async (): Promise<string> =>
    page.locator('#map').evaluate((el) => (el as HTMLElement).style.cursor);
  await page.mouse.move(cx + 240, cy + 120);
  await expect.poll(cursorOf).toBe('');
  await page.mouse.move(cx, cy);
  await expect.poll(cursorOf).toBe('grab');
  await page.mouse.down();
  await expect.poll(cursorOf).toBe('grabbing');
  await page.mouse.up();
  await expect.poll(cursorOf).toBe('grab');

  // Reload: die App öffnet den Report über die Session wieder, und die Pins
  // kommen aus dem Pin-Buch zurück — samt Beschriftung.
  await page.reload();
  await expect(page.locator('#forget')).toBeEnabled({ timeout: 15_000 });
  await page.locator('#pintool').click();
  await expect(page.locator('#pincount')).toHaveText('2 Pins');
  await expect(page.locator('#pinlist')).toContainText('Fähre');

  expect(errors, `uncaught errors: ${errors.join(' | ')}`).toEqual([]);
});

test('Eigene Overlays global ausblenden: wirkt sofort, übersteht Reload, löscht nichts', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/');
  await page.locator('#file').setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#forget')).toBeEnabled({ timeout: 15_000 });

  // Eine Zone zeichnen; über der Zone zeigt der Zeiger grab.
  const box = await page.locator('#map').boundingBox();
  const cx = (box?.x ?? 0) + (box?.width ?? 0) / 2;
  const cy = (box?.y ?? 0) + (box?.height ?? 0) / 2;
  await page.locator('#zonetool').click();
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 60, cy, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator('#zonecount')).toHaveText('1 Zone');
  const cursorOf = async (): Promise<string> =>
    page.locator('#map').evaluate((el) => (el as HTMLElement).style.cursor);
  await page.mouse.move(cx + 2, cy + 2);
  await expect.poll(cursorOf).toBe('grab');

  // Ansicht → Zonen aus. Die Zone ist jetzt weder gezeichnet noch wählbar:
  // der Zeiger über ihrem alten Platz ist default, nicht grab.
  await page.locator('#viewbtn').click();
  await expect(page.locator('#viewpanel')).toBeVisible();
  await page.locator('#userzones').uncheck();
  await page.locator('#viewbtn').click();
  await expect(page.locator('#viewpanel')).toBeHidden();
  await page.mouse.move(cx + 240, cy + 120);
  await page.mouse.move(cx + 2, cy + 2);
  await expect.poll(cursorOf).toBe('');

  // Wieder an: der Zeiger folgt sofort wieder.
  await page.locator('#viewbtn').click();
  await page.locator('#userzones').check();
  await page.locator('#viewbtn').click();
  await page.mouse.move(cx + 240, cy + 120);
  await page.mouse.move(cx + 2, cy + 2);
  await expect.poll(cursorOf).toBe('grab');

  // Pin analog: setzen, ausblenden, der Zeiger folgt nicht mehr.
  await page.locator('#pintool').click();
  await page.mouse.click(cx + 120, cy + 60);
  await expect(page.locator('#pincount')).toHaveText('1 Pin');
  await page.mouse.move(cx + 240, cy + 120);
  await page.mouse.move(cx + 120, cy + 60);
  await expect.poll(cursorOf).toBe('grab');
  await page.locator('#viewbtn').click();
  await page.locator('#userpins').uncheck();
  await page.locator('#viewbtn').click();
  await page.mouse.move(cx + 240, cy + 120);
  await page.mouse.move(cx + 120, cy + 60);
  await expect.poll(cursorOf).toBe('');

  // Reload: beide Schalter bleiben aus (View-Einstellung übersteht den
  // Reload), aber Zone und Pin stehen unverändert im Buch — Ausblenden
  // löscht nichts. Also auch die wieder eingeschalteten Zonen vorher
  // wieder aus.
  await page.locator('#viewbtn').click();
  await page.locator('#userzones').uncheck();
  await page.locator('#viewbtn').click();
  await page.reload();
  await expect(page.locator('#forget')).toBeEnabled({ timeout: 15_000 });
  await page.locator('#viewbtn').click();
  await expect(page.locator('#userzones')).not.toBeChecked();
  await expect(page.locator('#userpins')).not.toBeChecked();
  await page.locator('#viewbtn').click();
  await page.locator('#zonetool').click();
  await expect(page.locator('#zonecount')).toHaveText('1 Zone');
  await page.locator('#zonetool').click();
  await page.locator('#pintool').click();
  await expect(page.locator('#pincount')).toHaveText('1 Pin');

  expect(errors, `uncaught errors: ${errors.join(' | ')}`).toEqual([]);
});

test('Pan im Browse-Modus: grabbing-Cursor während des Ziehens', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/');
  await page.locator('#file').setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#forget')).toBeEnabled({ timeout: 15_000 });

  const cursorOf = async (): Promise<string> =>
    page.locator('#map').evaluate((el) => (el as HTMLElement).style.cursor);

  const box = await page.locator('#map').boundingBox();
  const cx = (box?.x ?? 0) + (box?.width ?? 0) / 2;
  const cy = (box?.y ?? 0) + (box?.height ?? 0) / 2;

  // Browse-Modus: Default-Cursor; der Pan bestätigt sich erst, wenn er
  // wirklich zieht (2-px-Schwelle), und fällt beim Loslassen ab.
  await expect.poll(cursorOf).toBe('');
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 30, cy + 20, { steps: 4 });
  await expect.poll(cursorOf).toBe('grabbing');
  await page.mouse.up();
  await expect.poll(cursorOf).toBe('');

  expect(errors, `uncaught errors: ${errors.join(' | ')}`).toEqual([]);
});

test('Antwort-Verlauf: mehrere Antworten stapeln, älteste fällt ab, Klick holt eine Zeile zurück', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/');
  await page.locator('#file').setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#forget')).toBeEnabled({ timeout: 15_000 });

  // vier Commits: der Stapel über der Pill zeigt die letzten drei,
  // die älteste („1+2 = 3“) ist weg; die neueste klebt an der Pill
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

  // ans folgt der neuesten Zeile (4+4 = 8)
  await page.locator('#routeinput').fill('ans');
  await expect(page.locator('#routelab')).toHaveText('8', { timeout: 5_000 });
  await page.locator('#routeinput').fill('');

  // ein Klick auf eine Stapelzeile setzt genau diese Zeile zurück
  await page.locator('#ansline button').first().click();
  await expect(page.locator('#routeinput')).toHaveValue('2+2');

  // Enter auf leerer Zeile räumt den ganzen Stapel weg
  await page.locator('#routeinput').fill('');
  await page.locator('#routeinput').press('Enter');
  await expect(page.locator('#ansline')).toBeHidden();

  expect(errors, `uncaught errors: ${errors.join(' | ')}`).toEqual([]);
});

test('Rechtsklick auf Panel oder Karte beendet das Overlay-Werkzeug', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/');
  await page.locator('#file').setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#forget')).toBeEnabled({ timeout: 15_000 });

  // Zonen-Panel: ein Rechtsklick auf die Panel-Fläche (Hinweiszeile, nicht
  // das Label-Feld) beendet das Werkzeug (der Bug: bislang geschah nichts —
  // der Handler saß nur auf dem Canvas, nicht am Panel).
  await page.locator('#zonetool').click();
  await expect(page.locator('#zonepanel')).toBeVisible();
  await expect(page.locator('#zonetool')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.locator('#zonepanel p').click({ button: 'right' });
  await expect(page.locator('#zonepanel')).toBeHidden();
  await expect(page.locator('#zonetool')).toHaveAttribute(
    'aria-pressed',
    'false',
  );

  // Karte-Rechtsklick beendet es ebenfalls (wie Esc) — der geteilte Handler
  // hat den Canvas-Kick nicht verloren.
  await page.locator('#zonetool').click();
  await expect(page.locator('#zonepanel')).toBeVisible();
  const box = await page.locator('#map').boundingBox();
  await page.locator('#map').click({
    button: 'right',
    position: { x: (box?.width ?? 0) / 2, y: (box?.height ?? 0) / 2 },
  });
  await expect(page.locator('#zonepanel')).toBeHidden();

  // Pin-Panel: Rechtsklick auf die Panel-Fläche (Hinweiszeile, nicht das
  // Label-Feld) beendet es derselbe Kick.
  await page.locator('#pintool').click();
  await expect(page.locator('#pinpanel')).toBeVisible();
  await page.locator('#pinpanel p').click({ button: 'right' });
  await expect(page.locator('#pinpanel')).toBeHidden();
  await expect(page.locator('#pintool')).toHaveAttribute(
    'aria-pressed',
    'false',
  );

  // Rechtsklick auf das Label-Eingabefeld beendet das Werkzeug NICHT — das
  // Textfeld behält sein natives Menü (Paste beim Editieren).
  await page.locator('#pintool').click();
  await expect(page.locator('#pinpanel')).toBeVisible();
  await page.locator('#pinlabel').click({ button: 'right' });
  await expect(page.locator('#pinpanel')).toBeVisible();
  await expect(page.locator('#pintool')).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  expect(errors, `uncaught errors: ${errors.join(' | ')}`).toEqual([]);
});

test('Versionshistorie-Dialog zeigt das Changelog, neueste zuerst, mit Copyright und Build-Stempel', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));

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
  // \s+ statt Leerzeichen: toHaveText matcht die Regex gegen das rohe
  // textContent, und im Markup stehen die Spans über mehrere Zeilen.
  await expect(page.locator('#changelogdlg small')).toHaveText(
    /©\s+\d{4}\s+Thomas\s+Gritzan\s+·\s+Build\s+\S+\s+·\s+\d{4}-\d{2}-\d{2}/,
  );

  await page.locator('#changelogclose').click();
  await expect(dlg).toBeHidden();

  expect(errors, `uncaught errors: ${errors.join(' | ')}`).toEqual([]);
});

test('Drop-Hinweis: über offener Karte nennt er den Ersatz, leer bleibt er stehen', async ({
  page,
}) => {
  const drag = (type: string): Promise<void> =>
    page.evaluate((t) => {
      window.dispatchEvent(
        new DragEvent(t, { bubbles: true, cancelable: true }),
      );
    }, type);

  await page.goto('/');

  // leerer Viewer: der Platzhalter steht schon von vornherein, ein Drag hält ihn
  await drag('dragenter');
  await expect(page.locator('#drop')).toBeVisible();
  await expect(page.locator('#drop small:not(.drop-note)')).toBeVisible();
  await drag('dragleave');
  await expect(page.locator('#drop')).toBeVisible();

  // offene Karte: derselbe Hinweis, aber die Zeile nennt, was der Drop tut
  await page.locator('#file').setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#reportmeta')).toContainText('Regionen', {
    timeout: 15_000,
  });
  await expect(page.locator('#drop')).toBeHidden();
  await drag('dragenter');
  await expect(page.locator('#drop')).toBeVisible();
  await expect(page.locator('#drop .drop-note')).toBeVisible();
  await expect(page.locator('#drop small:not(.drop-note)')).toBeHidden();
  await drag('dragleave');
  await expect(page.locator('#drop')).toBeHidden();
});

test('Auswahl-Werkzeug: Alle nimmt die ganze Ebene, Drag malt, PNG-Bereich folgt', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/');
  await page.locator('#file').setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#forget')).toBeEnabled({ timeout: 15_000 });

  await page.locator('#selecttool').click();
  await expect(page.locator('#selectpanel')).toBeVisible();
  await expect(page.locator('#selecttool')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.locator('#selectcount')).toHaveText('');
  // Das aktive Werkzeug ist auch sichtbar: Rahmen und Icon tragen den Akzent.
  const color = (id: string) =>
    page.locator(id).evaluate((el) => getComputedStyle(el).borderTopColor);
  expect(await color('#selecttool')).not.toBe(await color('#zonetool'));

  // Das Auftauchen der Zählung darf das Panel nicht verschieben: die erste
  // Schaltfläche behält ihre Position, wenn „6 markiert“ erscheint.
  const firstButtonY = (await page.locator('#select-all').boundingBox())?.y;
  // „Alle“ nimmt die ganze Ebene (tiny.cr hat 6 Regionen auf Ebene 0).
  await page.locator('#select-all').click();
  await expect(page.locator('#selectcount')).toHaveText('6 markiert');
  expect((await page.locator('#select-all').boundingBox())?.y).toBe(
    firstButtonY,
  );
  await page.locator('#select-invert').click();
  await expect(page.locator('#selectcount')).toHaveText('');

  // Ein Drag malt die Hexe, die er streift: eine Serpentine über die ganze
  // Canvas trifft sicher jede der wenigen Regionen von tiny.cr.
  const box = await page.locator('#map').boundingBox();
  const left = (box?.x ?? 0) + (box?.width ?? 0) * 0.05;
  const right = (box?.x ?? 0) + (box?.width ?? 0) * 0.95;
  const top = (box?.y ?? 0) + (box?.height ?? 0) * 0.1;
  const bottom = (box?.y ?? 0) + (box?.height ?? 0) * 0.9;
  await page.mouse.move(left, top);
  await page.mouse.down();
  for (let row = 0; row < 6; row++) {
    const y = top + ((bottom - top) * row) / 5;
    await page.mouse.move(row % 2 === 0 ? right : left, y, { steps: 20 });
  }
  await page.mouse.up();
  await expect(page.locator('#selectcount')).toHaveText(/\d+ markiert/);

  // Der PNG-Dialog bietet die markierten Regionen als Bereich an.
  await page.locator('#exportpng').click();
  await expect(page.locator('#pngdlg')).toBeVisible();
  await expect(page.locator('#pngscope option[name=selection]')).toBeEnabled();
  await page.locator('#pngscope').selectOption('selection');
  await expect(page.locator('#pngsize')).toContainText('Auswahl');
  await page.locator('#pngcancel').click();
  await expect(page.locator('#pngdlg')).toBeHidden();

  // „Keine“ leert die Auswahl wieder.
  await page.locator('#select-none').click();
  await expect(page.locator('#selectcount')).toHaveText('');

  // Esc beendet das Werkzeug, die Auswahl bleibt aber stehen.
  await page.keyboard.press('Escape');
  await expect(page.locator('#selectpanel')).toBeHidden();
  await expect(page.locator('#selecttool')).toHaveAttribute(
    'aria-pressed',
    'false',
  );

  expect(errors, `uncaught errors: ${errors.join(' | ')}`).toEqual([]);
});

test('Auswahl in Zone umwandeln: freie Zone entsteht, Werkzeug wechselt', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('/');
  await page.locator('#file').setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#forget')).toBeEnabled({ timeout: 15_000 });

  await page.locator('#selecttool').click();
  await page.locator('#select-all').click();
  await expect(page.locator('#selectcount')).toHaveText('6 markiert');
  await expect(page.locator('#select-to-zone')).toBeEnabled();

  await page.locator('#select-to-zone').click();
  // Das Zonen-Werkzeug übernimmt, die Zone ist gewählt und beschriftbar,
  // die Markierung ist leer.
  await expect(page.locator('#zonetool')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.locator('#zonepanel')).toBeVisible();
  await expect(page.locator('#zonecount')).toHaveText('1 Zone');
  await expect(page.locator('#selectcount')).toHaveText('');
  await expect(page.locator('#zonelabel')).toBeFocused();

  // Die Zone übersteht den Reload (persistiert wie jede andere).
  await page.reload();
  await expect(page.locator('#forget')).toBeEnabled({ timeout: 15_000 });
  await page.locator('#zonetool').click();
  await expect(page.locator('#zonecount')).toHaveText('1 Zone');

  expect(errors, `uncaught errors: ${errors.join(' | ')}`).toEqual([]);
});

test('Kartenstil: Seekarte wirkt sofort, in der Legende und nach dem Reload', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto('/');
  await page.locator('#file').setInputFiles(resolve('test/fixtures/tiny.cr'));
  await expect(page.locator('#forget')).toBeEnabled({ timeout: 15_000 });

  // Mittlere Farbe der linken oberen Kartenecke, dort ist nichts bekannt.
  const corner = (): Promise<number[]> =>
    page.locator('#map').evaluate((el) => {
      const ctx = (el as HTMLCanvasElement).getContext('2d')!;
      return [...ctx.getImageData(4, 4, 1, 1).data.slice(0, 3)];
    });
  const swatch = page.locator('#legend .swatch .fill').first();
  expect(await corner()).toEqual([0x12, 0x16, 0x1c]);
  await expect(swatch).toHaveCSS('background-image', /terrain\//);

  await page.locator('#viewbtn').click();
  await page.locator('#mapstyle').getByText('Seekarte').click();
  // warmes, dunkles Papier statt des blaugrauen Hintergrunds
  const [r, , b] = await corner();
  expect(r).toBeGreaterThan(b! + 10);
  await expect(swatch).toHaveCSS('background-image', 'none');

  await page.reload();
  await expect(page.locator('#forget')).toBeEnabled({ timeout: 15_000 });
  await expect(page.locator('#mapstyle input[value=chart]')).toBeChecked();
  const [r2, , b2] = await corner();
  expect(r2).toBeGreaterThan(b2! + 10);

  // Der Export übernimmt den Stil; das eigene Papier ersetzt den Hintergrund.
  await page.locator('#exportpng').click();
  await expect(page.locator('#pngstyle')).toHaveValue('chart');
  await expect(page.locator('#pngbg')).toBeDisabled();
  const download = page.waitForEvent('download');
  await page.locator('#pngsave').click();
  expect((await download).suggestedFilename()).toMatch(/\.png$/);
  expect(errors).toEqual([]);
});
