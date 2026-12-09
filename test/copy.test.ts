import { describe, expect, it } from 'vitest';

import { copyEntries } from '../src/copy.ts';
import type { Region } from '../src/model.ts';

const region = (over: Partial<Region> = {}): Region => ({
  x: 12,
  y: -3,
  plane: 0,
  terrain: 'plains',
  ...over,
});

describe('copyEntries', () => {
  it('koordinaten kommen zuerst und copyen als „x,y" wie csmapfx', () => {
    const entries = copyEntries(region(), undefined);
    expect(entries[0]).toEqual({ label: 'Koordinaten', value: '12,-3' });
  });

  it('nennt nur Felder, die die Region wirklich hat', () => {
    const entries = copyEntries(region(), undefined);
    expect(entries.map((e) => e.label)).toEqual(['Koordinaten', 'Terrain']);
  });

  it('nimmt Name und Inselname mit, wenn gesetzt', () => {
    const entries = copyEntries(region({ name: 'Testheim' }), 'Test');
    expect(entries.map((e) => e.label)).toEqual([
      'Koordinaten',
      'Name',
      'Terrain',
      'Insel',
    ]);
    expect(entries[1]?.value).toBe('Testheim');
    expect(entries[3]?.value).toBe('Test');
  });

  it('Terrain copyt die Beschriftung, der Rohwert geht vor', () => {
    expect(copyEntries(region(), undefined)[1]?.value).toBe('Ebene');
    expect(
      copyEntries(region({ terrainRaw: 'Rauchender Vulkan' }), undefined)[1]
        ?.value,
    ).toBe('Rauchender Vulkan');
  });
});
