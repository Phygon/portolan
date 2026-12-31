import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import { BoxDashed, CircleDashed, Flag, MapPin, TreePalm } from 'lucide-react';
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
    id: 'zonetool',
    label: 'Zonen-Werkzeug',
    key: 'Z',
    Icon: CircleDashed,
  },
  { tool: 'pin', id: 'pintool', label: 'Pin-Werkzeug', key: 'P', Icon: MapPin },
  {
    tool: 'area',
    id: 'areatool',
    label: 'Gebiete-Werkzeug',
    key: 'G',
    Icon: Flag,
  },
  {
    tool: 'island',
    id: 'islandtool',
    label: 'Insel-Werkzeug',
    key: 'I',
    Icon: TreePalm,
  },
] as const;

/** Die Werkzeuge als feste Spalte links neben der Karte. */
export function ToolBar() {
  const report = useAtomValue(reportAtom);
  const exporting = useAtomValue(exportingAtom);
  const setSettings = useSetAtom(viewSettingsAtom);
  const [overlayTool, setOverlayTool] = useAtom(overlayToolAtom);

  function toggleTool(tool: (typeof TOOLS)[number]['tool']): void {
    if (tool === 'area' && overlayTool !== 'area') {
      setSettings((current) => ({ ...current, territories: true }));
    }
    setOverlayTool(overlayTool === tool ? 'none' : tool);
  }

  return (
    <nav
      id="toolbar"
      aria-label="Werkzeuge"
      className="flex min-h-0 flex-col items-center gap-2 overflow-y-auto border-r border-line bg-panel p-1.5"
    >
      {TOOLS.map(({ tool, id, label, key, Icon }) => (
        <Tooltip key={tool} label={label} shortcut={key} side="right">
          <Button
            variant="outline"
            id={id}
            aria-label={label}
            aria-keyshortcuts={key}
            aria-pressed={overlayTool === tool}
            size="icon"
            disabled={!report || exporting}
            onClick={() => toggleTool(tool)}
          >
            <Icon size={16} aria-hidden="true" />
          </Button>
        </Tooltip>
      ))}
    </nav>
  );
}
