import { Dialog as BaseDialog } from '@base-ui/react/dialog';
import { cn } from 'cn';
import { ScrollText } from 'lucide-react';
import { useState } from 'react';
import changelogMd from '../../../CHANGELOG.md?raw';
import {
  type ChangelogItem,
  type ChangelogSpan,
  parseChangelog,
} from '../../changelog.ts';
import { Button, buttonVariants, Tooltip } from './primitives.tsx';

declare const __BUILD__: { sha: string; date: string };

const sections = parseChangelog(changelogMd);

function ChangelogSpans({ spans }: { spans: ChangelogSpan[] }) {
  return spans.map((span, index) => {
    const key = `${index}-${span.text}`;
    if (span.href) {
      return (
        <a
          key={key}
          className="bluelink"
          href={span.href}
          target="_blank"
          rel="noopener"
        >
          {span.text}
        </a>
      );
    }
    if (span.code) {
      return (
        <code key={key} className="rounded bg-control px-1 font-mono text-xs">
          {span.text}
        </code>
      );
    }
    if (span.bold) return <strong key={key}>{span.text}</strong>;
    return <span key={key}>{span.text}</span>;
  });
}

function ChangelogItemView({ item }: { item: ChangelogItem }) {
  if ('items' in item) {
    return (
      <li>
        <ChangelogSpans spans={item.label} />
        <ul className="mt-1 grid list-[circle] gap-1 pl-4 leading-relaxed">
          {item.items.map((spans) => (
            <li key={JSON.stringify(spans)}>
              <ChangelogSpans spans={spans} />
            </li>
          ))}
        </ul>
      </li>
    );
  }
  return (
    <li>
      <ChangelogSpans spans={item.spans} />
    </li>
  );
}

export function ChangelogDialog() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Tooltip label="Versionshistorie">
        <Button
          variant="outline"
          id="changelogbtn"
          aria-label="Versionshistorie"
          size="icon"
          onClick={() => setOpen(true)}
        >
          <ScrollText size={16} aria-hidden="true" />
        </Button>
      </Tooltip>
      <BaseDialog.Root open={open} onOpenChange={setOpen}>
        <BaseDialog.Portal>
          <BaseDialog.Backdrop className="fixed inset-0 z-40 bg-black/55" />
          <BaseDialog.Viewport className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <BaseDialog.Popup
              id="changelogdlg"
              aria-labelledby="changelogtitle"
              className="flex max-h-[min(80dvh,720px)] w-[min(560px,calc(100vw-24px))] flex-col rounded-md border border-line bg-panel p-0 text-text shadow-xl"
            >
              <BaseDialog.Title
                id="changelogtitle"
                className="font-heading chart:text-base border-b border-line px-4 py-2.5 text-sm font-semibold"
              >
                Versionshistorie
              </BaseDialog.Title>
              <BaseDialog.Description className="sr-only">
                Änderungen an portolan, neueste zuerst.
              </BaseDialog.Description>
              <div
                id="changelogbody"
                className="min-h-0 flex-1 overflow-y-auto px-4 py-3 text-sm"
              >
                {sections.map((section) => (
                  <section key={section.date} className="mb-4 last:mb-0">
                    <h3 className="mb-1.5 text-xs font-semibold text-accent tabular-nums">
                      {section.date}
                    </h3>
                    <ul className="grid list-disc gap-1 pl-4 leading-relaxed">
                      {section.items.map((item) => (
                        <ChangelogItemView
                          key={JSON.stringify(item)}
                          item={item}
                        />
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
              <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-2.5">
                <small className="text-[11px] leading-relaxed text-muted">
                  Portolan · © 2026 Thomas Gritzan · Build{' '}
                  <span id="changelogbuild" className="font-mono">
                    {__BUILD__.sha}
                  </span>{' '}
                  ·{' '}
                  <span id="changelogbuilddate" className="font-mono">
                    {__BUILD__.date}
                  </span>
                </small>
                <BaseDialog.Close
                  id="changelogclose"
                  className={cn(
                    buttonVariants({ variant: 'outline', size: 'sm' }),
                    'h-auto shrink-0 px-3 py-1',
                  )}
                >
                  Schließen
                </BaseDialog.Close>
              </div>
            </BaseDialog.Popup>
          </BaseDialog.Viewport>
        </BaseDialog.Portal>
      </BaseDialog.Root>
    </>
  );
}
