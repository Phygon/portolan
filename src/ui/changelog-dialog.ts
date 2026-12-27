import {
  type ChangelogSection,
  type ChangelogSpan,
  parseChangelog,
} from '../changelog.ts';
import { $ } from './dom.ts';

export interface ChangelogBuild {
  sha: string;
  date: string;
}

function appendChangelogSpans(el: HTMLElement, spans: ChangelogSpan[]): void {
  for (const span of spans) {
    if (span.href) {
      const a = document.createElement('a');
      a.className = 'bluelink';
      a.href = span.href;
      a.target = '_blank';
      a.rel = 'noopener';
      a.textContent = span.text;
      el.append(a);
    } else if (span.code) {
      const c = document.createElement('code');
      c.className = 'rounded bg-control px-1 font-mono text-[12px]';
      c.textContent = span.text;
      el.append(c);
    } else {
      const s = document.createElement(span.bold ? 'strong' : 'span');
      s.textContent = span.text;
      el.append(s);
    }
  }
}

function renderChangelog(
  root: HTMLElement,
  sections: ChangelogSection[],
): void {
  root.replaceChildren();
  for (const section of sections) {
    const head = document.createElement('h3');
    head.className =
      'mt-3 mb-1 text-[12px] font-semibold text-accent tabular-nums first:mt-0';
    head.textContent = section.date;
    const list = document.createElement('ul');
    list.className = 'grid list-disc gap-1 pl-4 leading-relaxed';
    for (const item of section.items) {
      const li = document.createElement('li');
      if ('items' in item) {
        appendChangelogSpans(li, item.label);
        const sub = document.createElement('ul');
        sub.className = 'grid list-[circle] gap-1 pl-4 leading-relaxed';
        for (const spans of item.items) {
          const subli = document.createElement('li');
          appendChangelogSpans(subli, spans);
          sub.append(subli);
        }
        li.append(sub);
      } else {
        appendChangelogSpans(li, item.spans);
      }
      list.append(li);
    }
    root.append(head, list);
  }
}

/** Set up the changelog dialog without ever interpreting markdown as HTML. */
export function setupChangelogDialog(
  markdown: string,
  build: ChangelogBuild,
): void {
  const dialog = $<HTMLDialogElement>('changelogdlg');
  $<HTMLSpanElement>('changelogbuild').textContent = build.sha;
  $<HTMLSpanElement>('changelogbuilddate').textContent = build.date;
  renderChangelog($('changelogbody'), parseChangelog(markdown));
  $('changelogbtn').addEventListener('click', () => dialog.showModal());
  $<HTMLButtonElement>('changelogclose').addEventListener('click', () =>
    dialog.close(),
  );
}
