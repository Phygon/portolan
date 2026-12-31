import { useSetAtom } from 'jotai';
import { useEffect, useLayoutEffect, useRef } from 'react';

import type { CopyEntry } from '../../copy.ts';
import { statusAtom } from '../../state.ts';

export interface ContextMenuState {
  entries: CopyEntry[];
  x: number;
  y: number;
}

interface ContextMenuProps {
  menu: ContextMenuState;
  onClose: () => void;
}

/** Kopiermenü am Rechtsklickpunkt, im Fenster gehalten. */
export function ContextMenu({ menu, onClose }: ContextMenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  const setStatus = useSetAtom(statusAtom);

  async function copyContextValue(entry: CopyEntry): Promise<void> {
    try {
      await navigator.clipboard.writeText(entry.value);
      setStatus(`${entry.label} kopiert`);
    } catch {
      setStatus('Kopieren fehlgeschlagen');
    }
  }

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const rect = element.getBoundingClientRect();
    element.style.left = `${Math.max(
      4,
      Math.min(menu.x, window.innerWidth - rect.width - 4),
    )}px`;
    element.style.top = `${Math.max(
      4,
      Math.min(menu.y, window.innerHeight - rect.height - 4),
    )}px`;
  }, [menu]);

  useEffect(() => {
    const isInside = (target: EventTarget | null) =>
      target instanceof Node && ref.current?.contains(target);
    const onClick = (event: MouseEvent) => {
      if (!isInside(event.target)) onClose();
    };
    const onContextMenu = (event: MouseEvent) => {
      if (!isInside(event.target)) onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('click', onClick);
    document.addEventListener('contextmenu', onContextMenu, true);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('click', onClick);
      document.removeEventListener('contextmenu', onContextMenu, true);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  return (
    <div
      ref={ref}
      id="ctxmenu"
      role="menu"
      aria-label="Region kopieren"
      className="fixed z-50 min-w-44 max-w-[calc(100vw-8px)] rounded-md border border-line bg-panel p-1 text-sm text-text shadow-xl"
      style={{ left: menu.x, top: menu.y }}
    >
      {menu.entries.map((entry) => (
        <button
          key={entry.label}
          type="button"
          role="menuitem"
          className="flex w-full cursor-pointer items-baseline justify-between gap-4 rounded px-2 py-1 text-left hover:bg-control"
          onClick={() => {
            onClose();
            void copyContextValue(entry);
          }}
        >
          <span className="shrink-0 text-muted">{entry.label}</span>
          <span className="min-w-0 break-words text-right">{entry.value}</span>
        </button>
      ))}
    </div>
  );
}
