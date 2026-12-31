import { cn } from 'cn';
import { Asterisk } from 'lucide-react';

import { type ShipIcon, shipIcon } from '../../render/shipping.ts';
import { ROUTE_DIRS } from '../../route/route.ts';
import { mayDepart } from '../../route/ship.ts';
import { Button, Tooltip } from './primitives.tsx';

const NAMES = [
  'Nordwest',
  'Nordost',
  'Ost',
  'Südost',
  'Südwest',
  'West',
] as const;

/** Die Zeichen der Seekarte, einfarbig. */
const SHIP_MARKS: Record<ShipIcon, string> = {
  // Boot: Lateinersegel über kleinem Rumpf
  raft: 'M-9 4.5Q0 6.5 9.5 3.5Q7 9.5 3 9.5H-2Q-6.5 9.5-9 4.5ZM-5.5 2.5L2.5-9.5Q6.5-3 5.5 2.5Q0 1-5.5 2.5Z',
  // Langboot: ein Rahsegel
  sailboat:
    'M-1-12H1V4H-1ZM-7-9H7Q10-4 7 1Q0-1.5-7 1Q-4.5-4-7-9ZM-12.5 1Q-12 9.5-5 9.5H5Q12 9.5 12.5 1Q10 4.5 5 4.5H-5Q-10 4.5-12.5 1Z',
  // größer: zwei Segel, Wimpel und hohe Kastelle
  trireme:
    'M-3.3-14H-1.7V3H-3.3ZM7.3-10H8.7V1H7.3ZM-2.5-14.5L4-13L-2.5-11.5ZM-7.5-10H2.5Q5-4 2.5 1H-7.5Q-5-4-7.5-10ZM4.8-7H11.2Q13-3 11.2 0H4.8Q6.6-3 4.8-7ZM-14.5-1H-8V4H6.5V1H14.5L12 8Q10.5 11.5 6 11.5H-7.5Q-12.5 11.5-13.5 6Z',
};

function ShipMark({ typ }: { typ: string }) {
  const icon = shipIcon(typ);
  return (
    <svg
      viewBox="-15 -15 30 27"
      className="h-4 w-4.5 fill-current"
      data-ship={icon}
      aria-hidden="true"
    >
      <path d={SHIP_MARKS[icon]} />
    </svg>
  );
}

/** Punkt im Kreis um die Mitte, in Prozent eines Hexes mit Spitze oben. */
function point(degrees: number, radius = 1): [number, number] {
  const a = (degrees * Math.PI) / 180;
  return [
    50 + Math.cos(a) * radius * (100 / Math.sqrt(3)),
    50 + Math.sin(a) * radius * 50,
  ];
}

/** `ROUTE_DIRS` beginnt bei NW und läuft im Uhrzeigersinn. */
const angle = (dir: number) => 240 + dir * 60;

/**
 * Die Küste als Hex aus sechs Feldern: kräftig die gewählte, blass die beiden
 * Nachbarn, in die das Schiff auch ablegen darf. Ein Schiffszeichen nennt die
 * Küsten aus dem Bericht.
 */
export function CoastPicker({
  coast,
  reported,
  onChange,
}: {
  coast: number | null;
  reported: { coast: number; typ: string }[];
  onChange: (coast: number | null) => void;
}) {
  return (
    <div className="relative mx-auto aspect-[0.866] w-40">
      {ROUTE_DIRS.map(({ token }, dir) => {
        const d = angle(dir);
        const selected = coast === dir;
        const ship = reported.find((s) => s.coast === dir);
        const [x, y] = point(d, 0.64);
        return (
          <Tooltip
            key={token}
            label={`${NAMES[dir]}küste${ship ? ` · ${ship.typ}` : ''}`}
          >
            <Button
              variant="plain"
              aria-label={token}
              aria-pressed={selected}
              aria-description={ship ? `${ship.typ} laut Bericht` : undefined}
              className={cn(
                'absolute inset-0 size-full rounded-none border-0 p-0 text-xs font-semibold focus-visible:brightness-150',
                selected
                  ? 'bg-accent text-bg'
                  : coast !== null && mayDepart(coast, dir)
                    ? 'bg-accent/15 text-text hover:bg-accent/30'
                    : 'bg-control text-text hover:bg-line',
              )}
              style={{
                clipPath: `polygon(50% 50%, ${[d - 30, d + 30]
                  .map((v) => point(v).map((n) => `${n.toFixed(2)}%`))
                  .map((p) => p.join(' '))
                  .join(', ')})`,
              }}
              onClick={() => onChange(dir)}
            >
              <span
                className="absolute grid -translate-x-1/2 -translate-y-1/2 justify-items-center"
                style={{ left: `${x}%`, top: `${y}%` }}
              >
                {token}
                {ship && <ShipMark typ={ship.typ} />}
              </span>
            </Button>
          </Tooltip>
        );
      })}
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 size-full fill-panel stroke-panel"
      >
        {ROUTE_DIRS.map(({ token }, dir) => {
          const [x, y] = point(angle(dir) + 30);
          return (
            <line key={token} x1="50" y1="50" x2={x} y2={y} strokeWidth="2" />
          );
        })}
        {/* die Fuge um das mittlere Hex */}
        <polygon
          stroke="none"
          points={ROUTE_DIRS.map((_, dir) =>
            point(angle(dir) + 30, 0.3).join(','),
          ).join(' ')}
        />
      </svg>
      {/* so hoch wie die Tooltips der Felder: über dem Hex */}
      <Tooltip label="Jede Richtung, etwa im Hafen" offset={78}>
        <Button
          variant="plain"
          aria-label="alle"
          aria-pressed={coast === null}
          className={cn(
            'absolute top-[37%] left-[37%] size-[26%] justify-center rounded-none border-0 p-0 focus-visible:brightness-150',
            coast === null
              ? 'bg-accent text-bg'
              : 'bg-control text-text hover:bg-line',
          )}
          style={{
            clipPath: `polygon(${ROUTE_DIRS.map((_, dir) =>
              point(angle(dir) + 30)
                .map((n) => `${n.toFixed(2)}%`)
                .join(' '),
            ).join(', ')})`,
          }}
          onClick={() => onChange(null)}
        >
          {/* gedreht: die Strahlen zeigen in die sechs Richtungen */}
          <Asterisk size={20} aria-hidden="true" className="rotate-90" />
        </Button>
      </Tooltip>
    </div>
  );
}
