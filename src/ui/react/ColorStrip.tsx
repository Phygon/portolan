import { ZONE_COLORS, type ZoneColorId } from '../../render/zones.ts';
import { Tooltip } from './primitives.tsx';

const swatch =
  'size-5 flex-none cursor-pointer rounded-full border border-line';

/** The preset colours and, last, the browser's picker for an own one. */
export function ColorStrip({
  id,
  value,
  noun,
  onChange,
}: {
  id: string;
  value: ZoneColorId;
  noun: 'Zone' | 'Pin' | 'Gebiet';
  onChange: (color: ZoneColorId) => void;
}) {
  const own = value.startsWith('#');
  const label = noun === 'Gebiet' ? 'Gebietsfarbe' : `${noun}Farbe`;
  return (
    <div id={id} className="flex flex-wrap gap-1.5">
      {ZONE_COLORS.map((color) => (
        <Tooltip key={color.id} label={color.label}>
          <button
            type="button"
            aria-label={`${label} ${color.label}`}
            aria-pressed={value === color.id}
            className={`${swatch} ${value === color.id ? 'ring-2 ring-white/80' : ''}`}
            style={{ backgroundColor: color.hex }}
            onClick={() => onChange(color.id)}
          />
        </Tooltip>
      ))}
      <Tooltip label="Eigene Farbe">
        <label
          className={`${swatch} relative overflow-hidden ${own ? 'ring-2 ring-white/80' : ''}`}
          style={{
            background: own
              ? value
              : 'conic-gradient(#f55, #fd5, #5d5, #5dd, #55f, #d5d, #f55)',
          }}
        >
          <input
            type="color"
            aria-label={`${label} eigene`}
            className="absolute inset-0 size-full cursor-pointer opacity-0"
            value={own ? value : '#888888'}
            onChange={(event) => onChange(event.target.value as ZoneColorId)}
          />
        </label>
      </Tooltip>
    </div>
  );
}
