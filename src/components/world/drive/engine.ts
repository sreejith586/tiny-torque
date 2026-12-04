// The drive map's pure half (MV-W13-03, F-29, D-115): a tiny hand-authored town — two avenues
// joined by cross streets, plots facing the avenues — the places that live on it, how a car moves
// along its roads, how a tap becomes a route, and when the car has "arrived" somewhere. No DOM,
// no canvas here: render.ts draws what this describes, DriveMap.tsx drives it from input events.
//
// Coordinates: tile space (column x, row y), floats for the car. Isometric projection lives in
// render.ts; this file never needs pixels.

export type TileKind = 'grass' | 'road' | 'tree' | 'plot';

/** What a plot stands for — every kind is a deep link into a screen that already exists. */
export type PlaceKind = 'home' | 'neighbour' | 'clubhouse' | 'shop' | 'workshop' | 'market';

export interface Plot {
  /** Stable id: the map cell ("c,r"). */
  cell: string;
  x: number;
  y: number;
  /** The road tile in front of the plot — where a car "arrives". */
  door: { x: number; y: number };
  /** Which kind the map authored this plot for; neighbour plots are filled from data in order. */
  slot: PlaceKind;
}

export interface TownMap {
  width: number;
  height: number;
  tiles: TileKind[][]; // [row][col]
  plots: Plot[];
}

/**
 * The town. Legend: `#` road, `.` grass, `T` tree, `H` home, `G` neighbour plot (filled from the
 * open-garages list in reading order), `C` clubhouse, `S` shop, `W` workshop (scan / add a car),
 * `M` Sunday market. Every plot sits just NORTH of an avenue (its door is the road tile below it,
 * so the car at a door is always in front of the building in the 2.5D painter's order); the two
 * avenues join through the cross streets, so every door is reachable from every other
 * (engine.test.ts proves it).
 */
export const TOWN_ROWS: readonly string[] = [
  '..G.T.G.T.C.T.G.T.G',
  '###################',
  '#.T.#.T.#.T.#.T.#..',
  '#...#...#...#...#..',
  '#G.H#.W.#.S.#M.G#G.',
  '###################',
  '.T...T...T...T...T.',
];

const SLOT_BY_CHAR: Record<string, PlaceKind> = {
  H: 'home',
  G: 'neighbour',
  C: 'clubhouse',
  S: 'shop',
  W: 'workshop',
  M: 'market',
};

export function parseTown(rows: readonly string[] = TOWN_ROWS): TownMap {
  const height = rows.length;
  const width = Math.max(...rows.map((r) => r.length));
  const tiles: TileKind[][] = rows.map((r) =>
    Array.from({ length: width }, (_, c) => {
      const ch = r[c] ?? '.';
      if (ch === '#') return 'road';
      if (ch === 'T') return 'tree';
      if (ch in SLOT_BY_CHAR) return 'plot';
      return 'grass';
    })
  );
  const plots: Plot[] = [];
  rows.forEach((r, y) => {
    for (let x = 0; x < r.length; x++) {
      const ch = r[x]!;
      const slot = SLOT_BY_CHAR[ch];
      if (!slot) continue;
      // the door is the road directly below, else directly above
      const below = tiles[y + 1]?.[x] === 'road';
      const above = tiles[y - 1]?.[x] === 'road';
      if (!below && !above) throw new Error(`plot at ${x},${y} faces no road`);
      plots.push({ cell: `${x},${y}`, x, y, door: { x, y: below ? y + 1 : y - 1 }, slot });
    }
  });
  return { width, height, tiles, plots };
}

export function isRoad(map: TownMap, x: number, y: number): boolean {
  return map.tiles[y]?.[x] === 'road';
}

/** Shortest road path (4-neighbour BFS) from one road tile to another, inclusive of both ends;
 *  null when either is off-road or unreachable. */
export function findPath(
  map: TownMap,
  from: { x: number; y: number },
  to: { x: number; y: number }
): Array<{ x: number; y: number }> | null {
  if (!isRoad(map, from.x, from.y) || !isRoad(map, to.x, to.y)) return null;
  const key = (x: number, y: number) => `${x},${y}`;
  const prev = new Map<string, string | null>([[key(from.x, from.y), null]]);
  const queue = [from];
  while (queue.length) {
    const cur = queue.shift()!;
    if (cur.x === to.x && cur.y === to.y) break;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      if (!isRoad(map, nx, ny) || prev.has(key(nx, ny))) continue;
      prev.set(key(nx, ny), key(cur.x, cur.y));
      queue.push({ x: nx, y: ny });
    }
  }
  if (!prev.has(key(to.x, to.y))) return null;
  const path: Array<{ x: number; y: number }> = [];
  let k: string | null = key(to.x, to.y);
  while (k) {
    const [x, y] = k.split(',').map(Number) as [number, number];
    path.push({ x, y });
    k = prev.get(k) ?? null;
  }
  return path.reverse();
}

// ---------------------------------------------------------------------------------------------
// Places: the data on the plots
// ---------------------------------------------------------------------------------------------

export interface Place {
  id: string;
  kind: PlaceKind;
  plot: Plot;
  /** Sign text on the map (the garage name, "Clubhouse", …). */
  label: string;
  /** Second line in the arrival card. */
  subtitle: string | null;
  /** Garage level for building height (1–5); places that are not garages pick a fixed one. */
  level: number;
  /** Where "Enter" goes. */
  href: string;
  /** The button label on the arrival card. */
  action: string;
  /** Neighbour plots: the collector's handle (for the story's "visit" steps). */
  handle?: string;
  /** Clubhouse: a meetup is live right now. */
  live?: boolean;
}

export interface NeighbourInput {
  userId: string;
  handle: string;
  name: string;
  level: number;
  city: string | null;
}

export interface MeetupInput {
  id: string;
  title: string;
  status: string;
  startsAt: string;
  hostHandle: string;
}

export interface TownInput {
  home: { name: string; level: number };
  neighbours: NeighbourInput[];
  meetups: MeetupInput[];
  /** Which places the viewer's flags open (D-028: a dark feature is not a place). */
  flags: { shop: boolean; meetups: boolean; market: boolean };
  /** Appended to every href in the fixture harness so review links stay in the harness. */
  hrefSuffix?: string;
}

/** Places on the plots: home, neighbours in order (extra neighbours wait for the next town),
 *  clubhouse (while meetups are on), shop (while the shop is on), workshop, market. Pure. */
export function placeTown(map: TownMap, input: TownInput): Place[] {
  const sfx = input.hrefSuffix ?? '';
  const places: Place[] = [];
  let n = 0;
  const live = input.meetups.find((m) => m.status === 'live') ?? null;
  const next = live ?? input.meetups.find((m) => m.status === 'scheduled') ?? null;
  for (const plot of map.plots) {
    switch (plot.slot) {
      case 'home':
        places.push({
          id: 'home',
          kind: 'home',
          plot,
          label: input.home.name,
          subtitle: 'Your garage',
          level: input.home.level,
          href: `/world/garage${sfx}`,
          action: 'Arrange garage',
        });
        break;
      case 'neighbour': {
        const g = input.neighbours[n++];
        if (!g) break; // an empty plot: "For sale" sign
        places.push({
          id: `g:${g.userId}`,
          kind: 'neighbour',
          plot,
          label: g.name,
          subtitle: `@${g.handle}${g.city ? ` · ${g.city}` : ''}`,
          level: g.level,
          href: `/world/g/${g.handle}${sfx}`,
          action: 'Visit garage',
          handle: g.handle,
        });
        break;
      }
      case 'clubhouse':
        if (!input.flags.meetups) break;
        places.push({
          id: 'clubhouse',
          kind: 'clubhouse',
          plot,
          label: 'Clubhouse',
          subtitle: live
            ? `${live.title} · live now`
            : next
              ? `Next: ${next.title}`
              : 'No meetups coming up',
          level: 3,
          href: next ? `/world/meetups/${next.id}${sfx}` : `/world/meetups${sfx}`,
          action: live ? 'Join the room' : next ? 'See the meetup' : 'Meetups',
          live: live !== null,
        });
        break;
      case 'shop':
        if (!input.flags.shop) break;
        places.push({
          id: 'shop',
          kind: 'shop',
          plot,
          label: 'World shop',
          subtitle: 'Levels, themes, decor',
          level: 2,
          href: `/world/shop${sfx}`,
          action: 'Shop',
        });
        break;
      case 'workshop':
        places.push({
          id: 'workshop',
          kind: 'workshop',
          plot,
          label: 'Workshop',
          subtitle: 'Scan or add a car',
          level: 2,
          href: `/garage/add${sfx}`,
          action: 'Add a car',
        });
        break;
      case 'market':
        if (!input.flags.market) break;
        places.push({
          id: 'market',
          kind: 'market',
          plot,
          label: 'Sunday market',
          subtitle: 'Cars for sale and trade',
          level: 1,
          href: `/market${sfx}`,
          action: 'Browse the market',
        });
        break;
    }
  }
  return places;
}

/** Where a story step points on the map (by the event its rule counts). */
export function placeKindForEvent(event: string): PlaceKind {
  switch (event) {
    case 'item.created':
    case 'item.made_public':
      return 'workshop';
    case 'world.visited':
    case 'world.kudos_given':
    case 'world.guestbook_posted':
      return 'neighbour';
    case 'meetup.rsvp':
    case 'meetup.checked_in':
      return 'clubhouse';
    case 'world.level_up':
    case 'world.item_bought':
      return 'shop';
    case 'listing.published':
    case 'offer.created':
    case 'offer.completed':
      return 'market';
    default:
      return 'home';
  }
}

/** The place a step sends the car to: the first of its kind on the map (for neighbours, the first
 *  one the viewer has not driven to yet in this session, else the first). */
export function placeForStep(
  places: readonly Place[],
  event: string,
  visited: ReadonlySet<string> = new Set()
): Place | null {
  const kind = placeKindForEvent(event);
  const candidates = places.filter((p) => p.kind === kind);
  return candidates.find((p) => !visited.has(p.id)) ?? candidates[0] ?? null;
}

// ---------------------------------------------------------------------------------------------
// The car
// ---------------------------------------------------------------------------------------------

export interface Car {
  x: number;
  y: number;
  /** Radians, 0 = +x (east), π/2 = +y (south). */
  heading: number;
  /** Tiles per second, signed (negative = reversing). */
  speed: number;
}

export interface Controls {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
}

export const CAR = {
  maxSpeed: 3.2, // tiles / s
  reverseSpeed: 1.4,
  accel: 5.5, // tiles / s²
  brake: 9,
  drag: 3.5,
  turnRate: 3.4, // rad / s at full speed
  /** How close to a door counts as "there" (tiles). */
  arriveRadius: 0.55,
} as const;

/** One physics step. Off-road is a wall: a move that would put the car's centre on a non-road
 *  tile is refused and the speed drops to zero (so a tap on a plot never drives through it). */
export function stepCar(map: TownMap, car: Car, controls: Controls, dt: number): Car {
  let { x, y, heading, speed } = car;
  const steer = (controls.left ? -1 : 0) + (controls.right ? 1 : 0);
  if (controls.up) speed = Math.min(CAR.maxSpeed, speed + CAR.accel * dt);
  else if (controls.down)
    speed =
      speed > 0.05
        ? Math.max(0, speed - CAR.brake * dt)
        : Math.max(-CAR.reverseSpeed, speed - CAR.accel * dt);
  else {
    // coast to a stop
    if (speed > 0) speed = Math.max(0, speed - CAR.drag * dt);
    else if (speed < 0) speed = Math.min(0, speed + CAR.drag * dt);
  }
  if (steer !== 0 && Math.abs(speed) > 0.05) {
    heading += steer * CAR.turnRate * dt * Math.sign(speed) * Math.min(1, Math.abs(speed) / 1.2);
  }
  const nx = x + Math.cos(heading) * speed * dt;
  const ny = y + Math.sin(heading) * speed * dt;
  if (isRoad(map, Math.floor(nx), Math.floor(ny))) {
    x = nx;
    y = ny;
  } else {
    // scrape along the axis that is still on road (corners feel forgiving), else stop dead;
    // a scrape costs speed so a car pinned against a wall does not sit at full throttle
    const dx = Math.abs(nx - x);
    const dy = Math.abs(ny - y);
    if (dx > 1e-4 && isRoad(map, Math.floor(nx), Math.floor(y))) {
      x = nx;
      speed *= 0.5;
    } else if (dy > 1e-4 && isRoad(map, Math.floor(x), Math.floor(ny))) {
      y = ny;
      speed *= 0.5;
    } else speed = 0;
  }
  return { x, y, heading, speed };
}

/** The tile centre of a road cell. */
export function centre(t: { x: number; y: number }): { x: number; y: number } {
  return { x: t.x + 0.5, y: t.y + 0.5 };
}

export function distance(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** The place whose door the (slow or stopped) car is at, nearest first; null when driving past. */
export function arrivedAt(places: readonly Place[], car: Car): Place | null {
  if (Math.abs(car.speed) > 0.6) return null;
  let best: Place | null = null;
  let bestD: number = CAR.arriveRadius;
  for (const p of places) {
    const d = distance(car, centre(p.plot.door));
    if (d < bestD) {
      best = p;
      bestD = d;
    }
  }
  return best;
}

/** Turn a BFS tile path into the controls that follow it: aim at the next waypoint, accelerate,
 *  steer towards it, and brake for the last one. Returns null once the path is done. */
export function autopilot(
  car: Car,
  path: ReadonlyArray<{ x: number; y: number }>,
  index: number
): { controls: Controls; index: number } | null {
  let i = index;
  while (i < path.length && distance(car, centre(path[i]!)) < 0.35) i++;
  if (i >= path.length) return null;
  const target = centre(path[i]!);
  const want = Math.atan2(target.y - car.y, target.x - car.x);
  let diff = want - car.heading;
  while (diff > Math.PI) diff -= 2 * Math.PI;
  while (diff < -Math.PI) diff += 2 * Math.PI;
  const last = i === path.length - 1;
  const near = distance(car, target);
  const controls: Controls = {
    up: !(last && near < 0.9 && car.speed > 1.2),
    down: last && near < 0.9 && car.speed > 1.2,
    left: diff < -0.08,
    right: diff > 0.08,
  };
  // a sharp turn at speed overshoots: ease off until the nose is round
  if (Math.abs(diff) > 1.2 && car.speed > 1.0) {
    controls.up = false;
    controls.down = true;
  }
  return { controls, index: i };
}

/** A tap on tile (x, y): the plot itself or its door → that place; a road tile → that tile. */
export function targetForTap(
  map: TownMap,
  places: readonly Place[],
  x: number,
  y: number
): { place: Place | null; tile: { x: number; y: number } } | null {
  const place =
    places.find((p) => p.plot.x === x && p.plot.y === y) ??
    places.find((p) => p.plot.door.x === x && p.plot.door.y === y) ??
    null;
  if (place) return { place, tile: place.plot.door };
  if (isRoad(map, x, y)) return { place: null, tile: { x, y } };
  return null;
}

/** Deterministic starting spot: the home door, facing east. */
export function spawn(places: readonly Place[], map: TownMap): Car {
  const home = places.find((p) => p.kind === 'home');
  const door = home?.plot.door ?? map.plots[0]?.door ?? { x: 0, y: 1 };
  return { ...centre(door), heading: 0, speed: 0 };
}
