import { useAtom, useAtomValue } from 'jotai';
import {
  BoxDashed,
  CircleDashed,
  EyeOff,
  Flag,
  MapPin,
  Route,
  TreePalm,
} from 'lucide-react';
import { useRef } from 'react';
import {
  exportingAtom,
  overlayToolAtom,
  reportAtom,
  viewSettingsAtom,
} from '../../state.ts';
import { Button, Tooltip } from './primitives.tsx';

const TOOLS = [
  {
    tool: 'select',
    id: 'selecttool',
    label: 'Auswahl-Werkzeug',
    key: 'A',
    Icon: BoxDashed,
  },
  {
    tool: 'zone',
    overlay: 'userZones',
    id: 'zonetool',
    label: 'Zonen-Werkzeug',
    key: 'Z',
    Icon: CircleDashed,
  },
  {
    tool: 'pin',
    overlay: 'userPins',
    id: 'pintool',
    label: 'Pin-Werkzeug',
    key: 'P',
    Icon: MapPin,
  },
  {
    tool: 'area',
    overlay: 'territories',
    id: 'areatool',
    label: 'Gebiete-Werkzeug',
    key: 'G',
    Icon: Flag,
  },
  {
    tool: 'route',
    overlay: 'routes',
    id: 'routetool',
    label: 'Routen-Werkzeug',
    key: 'T',
    Icon: Route,
  },
  {
    tool: 'island',
    id: 'islandtool',
    label: 'Insel-Werkzeug',
    key: 'I',
    Icon: TreePalm,
  },
] as const;

/** Touch kennt keinen Rechtsklick: so lange gedrückt schaltet das Overlay. */
const LONG_PRESS_MS = 500;

/**
 * Die Werkzeuge als feste Spalte links neben der Karte. Rechtsklick, langes
 * Drücken oder Shift+Taste blenden das Overlay eines Werkzeugs aus und ein.
 */
export function ToolBar() {
  const report = useAtomValue(reportAtom);
  const exporting = useAtomValue(exportingAtom);
  const [settings, setSettings] = useAtom(viewSettingsAtom);
  const [overlayTool, setOverlayTool] = useAtom(overlayToolAtom);
  const press = useRef<number | undefined>(undefined);
  /** ein langer Druck hat schon geschaltet: Klick und Kontextmenü schlucken */
  const held = useRef(false);

  type Tool = (typeof TOOLS)[number];

  function toggleTool(entry: Tool): void {
    const on = overlayTool !== entry.tool;
    // ein gewähltes Werkzeug zeigt, was es bearbeitet
    if (on && 'overlay' in entry)
      setSettings((current) => ({ ...current, [entry.overlay]: true }));
    setOverlayTool(on ? entry.tool : 'none');
  }

  function toggleOverlay(entry: Tool): void {
    if (!('overlay' in entry)) return;
    const shown = settings[entry.overlay];
    if (shown && overlayTool === entry.tool) setOverlayTool('none');
    setSettings((current) => ({ ...current, [entry.overlay]: !shown }));
  }

  const release = () => window.clearTimeout(press.current);

  return (
    <nav
      id="toolbar"
      aria-label="Werkzeuge"
      className="flex min-h-0 flex-col items-center gap-2 overflow-y-auto border-r border-line bg-panel p-1.5"
    >
      {TOOLS.map((entry) => {
        const { tool, id, label, key, Icon } = entry;
        const overlay = 'overlay' in entry;
        const hidden = overlay && !settings[entry.overlay];
        return (
          <Tooltip
            key={tool}
            label={
              overlay
                ? `${label} · Rechtsklick: ${hidden ? 'einblenden' : 'ausblenden'}`
                : label
            }
            shortcut={key}
            side="right"
          >
            <Button
              variant="outline"
              id={id}
              aria-label={label}
              aria-description={hidden ? 'Overlay ausgeblendet' : undefined}
              aria-keyshortcuts={overlay ? `${key} Shift+${key}` : key}
              aria-pressed={overlayTool === tool}
              size="icon"
              className="relative select-none"
              disabled={!report || exporting}
              onClick={() => {
                if (!held.current) toggleTool(entry);
                held.current = false;
              }}
              onContextMenu={(event) => {
                event.preventDefault();
                release();
                if (!held.current) toggleOverlay(entry);
              }}
              onPointerDown={(event) => {
                held.current = false;
                if (event.pointerType !== 'touch' || !overlay) return;
                press.current = window.setTimeout(() => {
                  held.current = true;
                  toggleOverlay(entry);
                }, LONG_PRESS_MS);
              }}
              onPointerUp={release}
              onPointerLeave={release}
              onPointerCancel={release}
            >
              <Icon size={16} aria-hidden="true" />
              {hidden && (
                <EyeOff
                  data-hidden-overlay
                  size={11}
                  aria-hidden="true"
                  className="absolute right-0 bottom-0 rounded-sm bg-panel text-muted"
                />
              )}
            </Button>
          </Tooltip>
        );
      })}
    </nav>
  );
}
