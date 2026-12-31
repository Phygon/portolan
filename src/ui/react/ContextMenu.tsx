import { Menu } from '@base-ui/react/menu';
import { useSetAtom } from 'jotai';

import type { CopyEntry } from '../../copy.ts';
import { statusAtom } from '../../state.ts';
import { MenuItem } from './primitives.tsx';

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
  const setStatus = useSetAtom(statusAtom);

  async function copyContextValue(entry: CopyEntry): Promise<void> {
    try {
      await navigator.clipboard.writeText(entry.value);
      setStatus(`${entry.label} kopiert`);
    } catch {
      setStatus('Kopieren fehlgeschlagen');
    }
  }

  // der Klickpunkt als Anker; Base UI hält das Menü im Fenster
  const anchor = {
    getBoundingClientRect: () => DOMRect.fromRect({ x: menu.x, y: menu.y }),
  };

  return (
    <Menu.Root
      open
      modal={false}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Menu.Portal>
        <Menu.Positioner
          className="z-50 outline-none"
          anchor={anchor}
          side="bottom"
          align="start"
          collisionPadding={4}
        >
          <Menu.Popup
            id="ctxmenu"
            aria-label="Region kopieren"
            className="min-w-44 max-w-[calc(100vw-8px)] rounded-md border border-line bg-panel p-1 text-sm text-text shadow-xl outline-none"
          >
            {menu.entries.map((entry) => (
              <MenuItem
                key={entry.label}
                className="items-baseline justify-between gap-4 px-2"
                onClick={() => void copyContextValue(entry)}
              >
                <span className="shrink-0 text-muted">{entry.label}</span>
                <span className="min-w-0 break-words text-right">
                  {entry.value}
                </span>
              </MenuItem>
            ))}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
