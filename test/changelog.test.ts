import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseChangelog } from '../src/changelog.ts';

describe('parseChangelog', () => {
  it('schneidet Abschnitte und Punkte aus dem Markdown', () => {
    const md = [
      '# Changelog',
      '',
      'Prosa vor dem ersten Abschnitt — wird ignoriert.',
      '',
      '## 2026-12-14',
      '- Erster Punkt',
      '- Zweiter Punkt',
      '',
      '## 2026-12-11',
      '- Älterer Punkt',
    ].join('\n');
    expect(parseChangelog(md)).toEqual([
      {
        date: '2026-12-14',
        items: [
          { spans: [{ text: 'Erster Punkt' }] },
          { spans: [{ text: 'Zweiter Punkt' }] },
        ],
      },
      { date: '2026-12-11', items: [{ spans: [{ text: 'Älterer Punkt' }] }] },
    ]);
  });

  it('zerlegt fett und Links in Spans', () => {
    const md =
      '## 2026-12-14\n- **Neu:** [Portolan](https://portolan.example) ist da';
    expect(parseChangelog(md)).toEqual([
      {
        date: '2026-12-14',
        items: [
          {
            spans: [
              { text: 'Neu:', bold: true },
              { text: ' ' },
              { text: 'Portolan', href: 'https://portolan.example' },
              { text: ' ist da' },
            ],
          },
        ],
      },
    ]);
  });

  it('zerlegt Inline-Code in Spans', () => {
    const md = '## 2026-12-14\n- Regionsnamen als `Insel`-Tags schreiben';
    expect(parseChangelog(md)).toEqual([
      {
        date: '2026-12-14',
        items: [
          {
            spans: [
              { text: 'Regionsnamen als ' },
              { text: 'Insel', code: true },
              { text: '-Tags schreiben' },
            ],
          },
        ],
      },
    ]);
  });

  it('lässt Markdown-Zeichen ohne Marker stehen', () => {
    const md = '## 2026-12-14\n- 100% *kapp* <b>nicht</b>';
    expect(parseChangelog(md)).toEqual([
      {
        date: '2026-12-14',
        items: [{ spans: [{ text: '100% *kapp* <b>nicht</b>' }] }],
      },
    ]);
  });

  it('macht aus einem Punkt mit Unterpunkten eine Gruppe', () => {
    const md = [
      '## 2026-12-05',
      '- **Export:**',
      '  - CR: Namen zurückschreiben',
      '  - PNG: Dialog und Streifen-Export',
      '- Einzelpunkt danach',
    ].join('\n');
    expect(parseChangelog(md)).toEqual([
      {
        date: '2026-12-05',
        items: [
          {
            label: [{ text: 'Export:', bold: true }],
            items: [
              [{ text: 'CR: Namen zurückschreiben' }],
              [{ text: 'PNG: Dialog und Streifen-Export' }],
            ],
          },
          { spans: [{ text: 'Einzelpunkt danach' }] },
        ],
      },
    ]);
  });

  it('macht auch einen flachen Punkt mit Unterpunkt zur Gruppe', () => {
    const md = [
      '## 2026-12-05',
      '- Gruppe:',
      '  - Eins',
      '- Zweiter:',
      '  - Zwei',
    ].join('\n');
    expect(parseChangelog(md)).toEqual([
      {
        date: '2026-12-05',
        items: [
          { label: [{ text: 'Gruppe:' }], items: [[{ text: 'Eins' }]] },
          { label: [{ text: 'Zweiter:' }], items: [[{ text: 'Zwei' }]] },
        ],
      },
    ]);
  });

  it('lässt ganz am Anfang stehende Unterpunkte flach', () => {
    const md = '## 2026-12-05\n  - Verwaist\n- Normal';
    expect(parseChangelog(md)).toEqual([
      {
        date: '2026-12-05',
        items: [
          { spans: [{ text: 'Verwaist' }] },
          { spans: [{ text: 'Normal' }] },
        ],
      },
    ]);
  });

  it('kennt nur ## als Abschnitt, keine ###-Überschriften', () => {
    const md = '## 2026-12-14\n- Punkt\n### 2026-12-13\n- nicht ein Abschnitt';
    expect(parseChangelog(md)).toEqual([
      {
        date: '2026-12-14',
        items: [
          { spans: [{ text: 'Punkt' }] },
          { spans: [{ text: 'nicht ein Abschnitt' }] },
        ],
      },
    ]);
  });

  it('wirft Abschnitte ohne Punkte und leere Eingaben weg', () => {
    expect(parseChangelog('')).toEqual([]);
    expect(
      parseChangelog('## 2026-12-14\n\n## 2026-12-13\n- doch einer'),
    ).toEqual([
      { date: '2026-12-13', items: [{ spans: [{ text: 'doch einer' }] }] },
    ]);
  });

  it('parst die echte CHANGELOG.md', () => {
    const md = readFileSync(
      new URL('../CHANGELOG.md', import.meta.url),
      'utf8',
    );
    const sections = parseChangelog(md);
    expect(sections.length).toBeGreaterThan(0);
    for (const s of sections) {
      expect(s.date, `Abschnitts-Datum ${s.date}`).toMatch(
        /^\d{4}-\d{2}-\d{2}$/,
      );
      expect(s.items.length, `Abschnitt ${s.date} ohne Punkte`).toBeGreaterThan(
        0,
      );
    }
    // Neueste zuerst: das steht im Kopf der Datei und muss zur Reihenheit passen.
    const dates = sections.map((s) => s.date);
    expect([...dates].sort().reverse()).toEqual(dates);
  });
});
