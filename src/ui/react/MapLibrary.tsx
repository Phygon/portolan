import { cn } from 'cn';
import { Map as MapIcon, Trash2 } from 'lucide-react';

import type { StoredMapMeta } from '../../settings.ts';
import { Button, Menu, MenuItem, Tooltip } from './primitives.tsx';

interface MapLibraryProps {
  entries: StoredMapMeta[];
  activeReport: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
  disabled?: boolean;
  error?: string;
}

function displayName(name: string): string {
  return name.replace(/\.(cr|txt)$/i, '');
}

/** Gespeicherte Karten umschalten oder einen Eintrag löschen. */
export function MapLibrary({
  entries,
  activeReport,
  open,
  onOpenChange,
  onOpen,
  onDelete,
  disabled = false,
  error,
}: MapLibraryProps) {
  return (
    <Menu
      inMenubar
      tooltip="Gespeicherte Karten — umschalten und löschen"
      align="start"
      open={open}
      onOpenChange={onOpenChange}
      contentClassName="p-1 w-[21rem] max-w-[calc(100vw-2rem)]"
      trigger={
        <Button variant="outline" aria-label="Karten">
          <MapIcon size={16} aria-hidden="true" />
          <span className="max-sm:sr-only">Karten</span>
        </Button>
      }
    >
      <div className="flex flex-col">
        {error && (
          <p role="alert" className="text-xs text-red-400">
            {error}
          </p>
        )}
        {entries.length === 0 ? (
          <p className="px-2 py-1 text-sm text-muted">
            keine gespeicherten Karten
          </p>
        ) : (
          entries.map((entry) => {
            const active = entry.report === activeReport;
            return (
              <div
                key={entry.report}
                data-map={entry.report}
                className="flex items-center gap-1 rounded hover:bg-control"
              >
                <Tooltip
                  label={
                    active ? `${entry.name} ist offen` : `${entry.name} öffnen`
                  }
                >
                  <MenuItem
                    className={cn(
                      'min-w-0 flex-1 px-2',
                      active && 'bg-control text-accent',
                    )}
                    aria-label={
                      active
                        ? `${entry.name} ist offen`
                        : `${entry.name} öffnen`
                    }
                    aria-current={active ? 'true' : undefined}
                    closeOnClick={false}
                    disabled={disabled}
                    onClick={() => onOpen(entry.report)}
                  >
                    <span className="min-w-0 flex-1 break-words">
                      {displayName(entry.name)}
                    </span>
                    {entry.turn != null && (
                      <span className="shrink-0 text-xs tabular-nums text-muted">
                        Runde {entry.turn}
                      </span>
                    )}
                  </MenuItem>
                </Tooltip>
                <Tooltip label="Karte aus der Bibliothek löschen">
                  <MenuItem
                    className="size-7 shrink-0 justify-center px-0 text-muted data-[highlighted]:bg-line data-[highlighted]:text-text"
                    aria-label={`${entry.name} löschen`}
                    closeOnClick={false}
                    disabled={disabled}
                    onClick={() => onDelete(entry.report)}
                  >
                    <Trash2 size={15} aria-hidden="true" />
                  </MenuItem>
                </Tooltip>
              </div>
            );
          })
        )}
      </div>
    </Menu>
  );
}
