import { useAtom } from 'jotai';
import { SlidersHorizontal } from 'lucide-react';

import { isMapStyle } from '../../render/map-style.ts';
import type { ViewSettings } from '../../settings.ts';
import { viewSettingsAtom } from '../../state.ts';
import {
  Button,
  Menu,
  MenuCheckboxItem,
  MenuGroup,
  MenuRadioGroup,
  MenuRadioItem,
} from './primitives.tsx';

/** „Ansicht“: Kartenstil und Overlay-Schalter. */
export function ViewMenu() {
  const [settings, setSettings] = useAtom(viewSettingsAtom);

  function updateSetting<K extends keyof ViewSettings>(
    key: K,
    value: ViewSettings[K],
  ): void {
    setSettings((current) => ({ ...current, [key]: value }));
  }

  return (
    <Menu
      inMenubar
      tooltip="Kartenansicht und Overlay-Optionen"
      contentClassName="flex max-h-[var(--available-height)] flex-col p-1"
      trigger={
        <Button variant="outline">
          <SlidersHorizontal size={16} aria-hidden="true" />
          <span className="max-sm:sr-only">Ansicht</span>
        </Button>
      }
    >
      <div className="flex min-h-0 w-56 flex-col gap-1 overflow-y-auto">
        <MenuGroup title="Stil">
          <MenuRadioGroup
            label="Kartenstil"
            value={settings.style}
            onValueChange={(style) => {
              if (isMapStyle(style)) {
                updateSetting('style', style);
              }
            }}
          >
            <MenuRadioItem value="plain">Schlicht</MenuRadioItem>
            <MenuRadioItem value="classic">Klassisch</MenuRadioItem>
            <MenuRadioItem value="chart">Seekarte</MenuRadioItem>
          </MenuRadioGroup>
        </MenuGroup>
        <MenuGroup title="Beschriftung">
          <MenuCheckboxItem
            checked={settings.islands}
            onChange={(checked) => updateSetting('islands', checked)}
          >
            Inselnamen
          </MenuCheckboxItem>
          <MenuCheckboxItem
            checked={settings.regionNames}
            onChange={(checked) => updateSetting('regionNames', checked)}
          >
            Regionsnamen
          </MenuCheckboxItem>
          <MenuCheckboxItem
            checked={settings.coords}
            onChange={(checked) => updateSetting('coords', checked)}
          >
            Koordinaten
          </MenuCheckboxItem>
        </MenuGroup>
        <MenuGroup title="Marker">
          <MenuCheckboxItem
            id="harbors"
            checked={settings.harbors}
            onChange={(checked) => updateSetting('harbors', checked)}
          >
            Häfen &amp; Leuchttürme
          </MenuCheckboxItem>
          <MenuCheckboxItem
            id="lhradius"
            checked={settings.lighthouseRadius}
            onChange={(checked) => updateSetting('lighthouseRadius', checked)}
          >
            Leuchtturm-Radius
          </MenuCheckboxItem>
          <MenuCheckboxItem
            id="ships"
            checked={settings.ships}
            onChange={(checked) => updateSetting('ships', checked)}
          >
            Schiffe
          </MenuCheckboxItem>
          <MenuCheckboxItem
            id="monsters"
            checked={settings.monsters}
            onChange={(checked) => updateSetting('monsters', checked)}
          >
            Monster
          </MenuCheckboxItem>
          <MenuCheckboxItem
            id="landing"
            checked={settings.landing}
            onChange={(checked) => updateSetting('landing', checked)}
          >
            Anlandbarkeit
          </MenuCheckboxItem>
        </MenuGroup>
        <MenuGroup title="Darstellung">
          <MenuCheckboxItem
            checked={settings.coastalHighlight}
            onChange={(checked) => updateSetting('coastalHighlight', checked)}
          >
            Küstenwasser hervorheben
          </MenuCheckboxItem>
          <MenuCheckboxItem
            checked={settings.deepOcean}
            onChange={(checked) => updateSetting('deepOcean', checked)}
          >
            Tiefsee abdunkeln
          </MenuCheckboxItem>
          <MenuCheckboxItem
            checked={settings.highlight}
            onChange={(checked) => updateSetting('highlight', checked)}
          >
            Insel hervorheben
          </MenuCheckboxItem>
          <MenuCheckboxItem
            id="ruler"
            checked={settings.ruler}
            onChange={(checked) => updateSetting('ruler', checked)}
          >
            Koordinatenrand
          </MenuCheckboxItem>
          <MenuCheckboxItem
            id="hexrose"
            checked={settings.hexRose}
            disabled={settings.style !== 'chart'}
            onChange={(checked) => updateSetting('hexRose', checked)}
          >
            Kompass mit Hex-Richtungen
          </MenuCheckboxItem>
          <MenuCheckboxItem
            id="whirls"
            checked={settings.whirls}
            onChange={(checked) => updateSetting('whirls', checked)}
          >
            Animationen anzeigen
          </MenuCheckboxItem>
        </MenuGroup>
      </div>
    </Menu>
  );
}
