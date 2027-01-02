import { type ZoneColorId, zoneColor } from '../../render/zones.ts';

/** CSS background of a colour field, striped for several colours. */
export function swatchBackground(colors: readonly ZoneColorId[]): string {
  const step = 100 / colors.length;
  const stops = colors.map(
    (c, i) => `${zoneColor(c).hex} ${i * step}% ${(i + 1) * step}%`,
  );
  return `linear-gradient(135deg, ${stops.join(', ')})`;
}
