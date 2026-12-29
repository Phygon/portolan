// CHANGELOG.md → Einträge für den Versionshistorie-Dialog (DESIGN.md §13).
// Verstanden wird eine bewusst kleine Markdown-Teilmenge: `## Datum`
// beginnt einen Abschnitt, `- ` einen Punkt, eingerücktes `- ` einen
// Unterpunkt des vorangehenden Top-Level-Punkts — daraus wird eine Gruppe,
// deren Text die Gruppen-Beschriftung ist. Innerhalb eines Punkts sind
// **fett**, `Code` und [Text](Link) möglich. Alles andere — Titel,
// Fließtext, Leerzeilen — wird ignoriert; der Einleitungstext kann für
// GitHub-Leser erklären, was das Format ist.
//
// Pure functions, kein DOM: die Übersetzung in Elemente passiert in
// React: src/ui/react/ChangelogDialog.tsx, hier entsteht nur die Struktur.

export type ChangelogSpan = {
  text: string;
  bold?: boolean;
  code?: boolean;
  href?: string;
};
/** Einzelner Punkt ohne Unterpointe. */
export type ChangelogPlain = { spans: ChangelogSpan[] };
/** Punkt mit Unterpunkten: `label` ist der Text des übergeordneten Punkts. */
export type ChangelogGroup = {
  label: ChangelogSpan[];
  items: ChangelogSpan[][];
};
export type ChangelogItem = ChangelogPlain | ChangelogGroup;
export type ChangelogSection = { date: string; items: ChangelogItem[] };

const SECTION = /^## (.*)$/;
const ITEM = /^(\s*)- (.*)$/;

/** `**fett**`, `Code` oder `[Text](Link)`; sonst normaler Text. */
function tokenize(text: string): ChangelogSpan[] {
  const inline = /\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)/g;
  const spans: ChangelogSpan[] = [];
  let last = 0;
  let match = inline.exec(text);
  while (match !== null) {
    if (match.index > last) spans.push({ text: text.slice(last, match.index) });
    const bold = match[1];
    const code = match[2];
    const label = match[3];
    const href = match[4];
    if (bold !== undefined) spans.push({ text: bold, bold: true });
    else if (code !== undefined) spans.push({ text: code, code: true });
    else if (label !== undefined && href !== undefined)
      spans.push({ text: label, href });
    last = match.index + match[0].length;
    match = inline.exec(text);
  }
  if (last < text.length) spans.push({ text: text.slice(last) });
  return spans;
}

export function parseChangelog(md: string): ChangelogSection[] {
  const sections: ChangelogSection[] = [];
  let current: ChangelogSection | null = null;
  for (const line of md.split('\n')) {
    const date = SECTION.exec(line)?.[1];
    if (date !== undefined) {
      current = { date: date.trim(), items: [] };
      sections.push(current);
      continue;
    }
    const match = ITEM.exec(line);
    const item = match?.[2];
    // Punkte vor dem ersten Abschnitt gehören in die Einleitung — weg.
    if (item === undefined || current === null) continue;
    const indent = match?.[1] ?? '';
    const lastItem = current.items[current.items.length - 1];
    if (indent === '' || lastItem === undefined) {
      // Top-Level; verwaiste Unterpunkte (kein Vorgänger) bleiben flach
      // statt zu verschwinden.
      current.items.push({ spans: tokenize(item) });
      continue;
    }
    if ('items' in lastItem) {
      lastItem.items.push(tokenize(item));
    } else {
      // Der flache Punkt wird zum Gruppen-Label.
      current.items[current.items.length - 1] = {
        label: lastItem.spans,
        items: [tokenize(item)],
      };
    }
  }
  return sections.filter((s) => s.items.length > 0);
}
