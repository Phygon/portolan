// Route A* off the main thread: the interactive previews (hover, popover,
// active row) run `computeRouteCore` here so a pointermove or keystroke never
// blocks the GUI. The terrain of the current plane is posted on map load /
// plane switch; a route request then walks it without crossing back to the
// main thread.
// (No `webworker` lib reference: tsconfig keeps the DOM lib, mixing both
// duplicates globals — same pattern as `parse-worker.ts`.)
import type { Terrain } from '../model.ts';
import type { HexPos } from '../route/astar.ts';
import { computeRouteCore, type RouteOutcome } from '../route/compute.ts';

interface TerrainMessage {
  type: 'terrain';
  /** `${x},${y}` → terrain for the current plane; absent cell = empty */
  terrain: Map<string, Terrain>;
}

interface RouteMessage {
  type: 'route';
  id: number;
  from: HexPos;
  goal: HexPos;
  forceSea: boolean;
  /** `undefined` = the A* default budget (500 000); previews cap it low */
  maxExpand: number | undefined;
}

type Request = TerrainMessage | RouteMessage;

interface Response {
  id: number;
  outcome: RouteOutcome;
}

const post = (message: Response): void => {
  (self as unknown as { postMessage(m: Response): void }).postMessage(message);
};

// the terrain of the plane on screen, posted on map load / plane switch
let terrain: Map<string, Terrain> = new Map();

self.addEventListener('message', (event: MessageEvent<Request>) => {
  const message = event.data;
  if (message.type === 'terrain') {
    terrain = message.terrain;
    return;
  }
  const outcome = computeRouteCore(
    message.from,
    message.goal,
    message.forceSea,
    message.maxExpand,
    (x, y) => terrain.get(`${x},${y}`),
  );
  post({ id: message.id, outcome });
});
