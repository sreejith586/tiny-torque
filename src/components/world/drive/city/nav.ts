// Turn-by-turn guidance on the real streets (MV-W16, F-29, pure): a planned route with the roads
// it follows and the turns along it, progress of the car against it (distance from the line,
// distance left, the next turn), Google-Maps-style re-routing when the driver takes a detour,
// and the notable things in the district — landmarks, named parks, collectors' places — so the
// HUD can say "Mayo Hall · 320 m · on your right" and label what you pass. Nothing here touches
// the DOM; DriveMap owns the timing (when to re-plan, when to show what).
import { centroid, dist, polygonArea, segmentDistance, SpatialHash } from './geom';
import type { Place } from './places';
import type { Building, Point } from './types';
import { nearestRoad, onRoad, routeBetween, type Car, type World } from './world';

export type TurnDir = 'left' | 'right' | 'slight-left' | 'slight-right' | 'uturn' | 'straight';

export interface Turn {
  /** Metres along the route where the turn happens. */
  at: number;
  dir: TurnDir;
  /** The road after the turn ('' when unnamed). */
  road: string;
}

export interface RouteLeg {
  /** Route point index this leg starts at. */
  from: number;
  /** Metres along the route at the leg's start. */
  at: number;
  len: number;
  road: string;
}

/** A notable thing near the route, in route order. */
export interface Waypoint {
  id: string;
  label: string;
  /** Metres along the route where it is abeam. */
  at: number;
  /** Driver's side when passing it. */
  side: 'left' | 'right';
  kind: NotableKind;
}

export interface NavRoute {
  /** The road polyline from the start's snap point to the destination's snap point. */
  path: Point[];
  /** Cumulative metres at each path point. */
  cum: number[];
  total: number;
  legs: RouteLeg[];
  turns: Turn[];
  waypoints: Waypoint[];
  dest: Point;
  destLabel: string;
  /** The place this leads to, when it is one (arrival ends the guidance). */
  placeId: string | null;
}

export interface NavProgress {
  /** Metres from the car to the nearest point of the route line. */
  offBy: number;
  /** Metres along the route of that nearest point. */
  along: number;
  /** Metres left to the destination along the route. */
  remaining: number;
  /** Straight-line metres to the destination. */
  direct: number;
  /** Off the route by more than the tolerance: time to think about re-planning. */
  offRoute: boolean;
  /** Path index of the segment the car is on (its start point). */
  segment: number;
  /** The next turn ahead and how far it is, or null when the route runs straight to the end. */
  nextTurn: (Turn & { inM: number }) | null;
  /** The road the route is on here. */
  road: string;
}

/** How far from the line counts as a detour (a wide carriageway is ~20 m edge to edge). */
export const OFF_ROUTE_M = 24;
/** A turn needs this much bend (radians) — anything less is "keep on". */
const TURN_RAD = 0.42; // ≈ 24°
const SHARP_RAD = 1.05; // ≈ 60°
const UTURN_RAD = 2.7; // ≈ 155°

function angleDiff(a: number, b: number): number {
  let d = b - a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
}

function roadNameAt(world: World, a: Point, b: Point): string {
  const fix = nearestRoad(world, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 8);
  return fix ? fix.seg.road.n : '';
}

/** Which way the driver turns going from heading `h0` to `h1` (x east, y south: a positive
 *  change of heading is clockwise on the map, i.e. a right turn). */
export function turnDirection(h0: number, h1: number): TurnDir {
  const d = angleDiff(h0, h1);
  const a = Math.abs(d);
  if (a >= UTURN_RAD) return 'uturn';
  if (a < TURN_RAD) return 'straight';
  if (a < SHARP_RAD) return d > 0 ? 'slight-right' : 'slight-left';
  return d > 0 ? 'right' : 'left';
}

/** Plan a route and annotate it. Null when there is no road route. */
export function planRoute(
  world: World,
  from: Point,
  to: Point,
  destLabel: string,
  placeId: string | null,
  notables: readonly Notable[] = []
): NavRoute | null {
  const raw = routeBetween(world, from, to);
  if (!raw || raw.length < 2) return null;
  // drop zero-length steps (the snap points can coincide with graph nodes)
  const path: Point[] = [raw[0]!];
  for (let i = 1; i < raw.length; i++) {
    const p = raw[i]!;
    const q = path[path.length - 1]!;
    if (dist(p[0], p[1], q[0], q[1]) > 0.2) path.push(p);
  }
  if (path.length < 2) path.push([to[0], to[1]]);
  const cum: number[] = [0];
  for (let i = 1; i < path.length; i++)
    cum.push(cum[i - 1]! + dist(path[i - 1]![0], path[i - 1]![1], path[i]![0], path[i]![1]));
  const total = cum[cum.length - 1]!;

  // legs: consecutive steps on the same named road
  const legs: RouteLeg[] = [];
  for (let i = 0; i < path.length - 1; i++) {
    const road = roadNameAt(world, path[i]!, path[i + 1]!);
    const len = cum[i + 1]! - cum[i]!;
    const last = legs[legs.length - 1];
    if (last && last.road === road) last.len += len;
    else legs.push({ from: i, at: cum[i]!, len, road });
  }

  // turns: a bend at a path point, or a change of road without much bend ("continue onto")
  const turns: Turn[] = [];
  for (let i = 1; i < path.length - 1; i++) {
    const p = path[i - 1]!;
    const q = path[i]!;
    const r = path[i + 1]!;
    const h0 = Math.atan2(q[1] - p[1], q[0] - p[0]);
    const h1 = Math.atan2(r[1] - q[1], r[0] - q[0]);
    const dir = turnDirection(h0, h1);
    if (dir === 'straight') continue;
    const road = roadNameAt(world, q, r);
    const prev = turns[turns.length - 1];
    // two bends within a few metres are one junction (a curved corner in the OSM geometry)
    if (prev && cum[i]! - prev.at < 9 && prev.dir === dir) {
      prev.road = road;
      continue;
    }
    turns.push({ at: cum[i]!, dir, road });
  }

  const waypoints = waypointsAlong(path, cum, notables, placeId);
  return { path, cum, total, legs, turns, waypoints, dest: [to[0], to[1]], destLabel, placeId };
}

/** Notables within reach of the route, in route order, with the side they pass on. */
function waypointsAlong(
  path: readonly Point[],
  cum: readonly number[],
  notables: readonly Notable[],
  destPlaceId: string | null,
  reach = 70
): Waypoint[] {
  const out: Waypoint[] = [];
  for (const n of notables) {
    if (n.placeId && n.placeId === destPlaceId) continue;
    let best: { d2: number; i: number; t: number; x: number; y: number } | null = null;
    for (let i = 0; i < path.length - 1; i++) {
      const a = path[i]!;
      const b = path[i + 1]!;
      // cheap reject on the segment's box
      if (
        n.x < Math.min(a[0], b[0]) - reach ||
        n.x > Math.max(a[0], b[0]) + reach ||
        n.y < Math.min(a[1], b[1]) - reach ||
        n.y > Math.max(a[1], b[1]) + reach
      )
        continue;
      const s = segmentDistance(n.x, n.y, a[0], a[1], b[0], b[1]);
      if (!best || s.d2 < best.d2) best = { d2: s.d2, i, t: s.t, x: s.x, y: s.y };
    }
    if (!best || best.d2 > reach * reach) continue;
    const a = path[best.i]!;
    const b = path[best.i + 1]!;
    const at = cum[best.i]! + best.t * (cum[best.i + 1]! - cum[best.i]!);
    // side: sign of the cross product of the travel direction and the offset to the thing
    const cross = (b[0] - a[0]) * (n.y - best.y) - (b[1] - a[1]) * (n.x - best.x);
    out.push({
      id: n.id,
      label: n.label,
      at,
      side: cross > 0 ? 'right' : 'left',
      kind: n.kind,
    });
  }
  out.sort((p, q) => p.at - q.at);
  return out;
}

/** Where the car stands against the route. `hint` is the segment it was on last time: a route
 *  that passes near itself later (around a block, back along a divided road) must not pull the
 *  car's progress forward, so the window around the hint wins while it is anywhere near. */
export function progressOn(route: NavRoute, car: Car, hint = -1): NavProgress {
  const { path, cum } = route;
  const nearest = (lo: number, hi: number) => {
    let best = { d2: Infinity, i: 0, t: 0 };
    for (let i = Math.max(0, lo); i < Math.min(path.length - 1, hi); i++) {
      const a = path[i]!;
      const b = path[i + 1]!;
      const s = segmentDistance(car.x, car.y, a[0], a[1], b[0], b[1]);
      if (s.d2 < best.d2) best = { d2: s.d2, i, t: s.t };
    }
    return best;
  };
  let best = { d2: Infinity, i: 0, t: 0 };
  if (hint >= 0 && hint < path.length - 1) {
    // back a little, ahead until the route is 220 m further on
    let lo = hint;
    while (lo > 0 && cum[hint]! - cum[lo - 1]! < 40) lo--;
    let hi = hint + 1;
    while (hi < path.length - 1 && cum[hi]! - cum[hint]! < 220) hi++;
    const w = nearest(lo, hi);
    if (w.d2 <= (OFF_ROUTE_M * 1.5) ** 2) best = w;
  }
  if (best.d2 === Infinity) best = nearest(0, path.length);
  const along = cum[best.i]! + best.t * (cum[best.i + 1]! - cum[best.i]!);
  const offBy = Math.sqrt(best.d2);
  const remaining = Math.max(0, route.total - along);
  const direct = dist(car.x, car.y, route.dest[0], route.dest[1]);
  let nextTurn: NavProgress['nextTurn'] = null;
  for (const t of route.turns) {
    if (t.at > along + 3) {
      nextTurn = { ...t, inM: t.at - along };
      break;
    }
  }
  let road = '';
  for (const leg of route.legs) {
    if (leg.at <= along + 0.01) road = leg.road;
    else break;
  }
  return {
    offBy,
    along,
    remaining,
    direct,
    offRoute: offBy > OFF_ROUTE_M,
    segment: best.i,
    nextTurn,
    road,
  };
}

/** The part of the route still ahead of the car (for drawing), starting at its projection. */
export function remainingPath(route: NavRoute, p: NavProgress, car: Car): Point[] {
  const i = p.segment;
  const a = route.path[i]!;
  const b = route.path[i + 1]!;
  const s = segmentDistance(car.x, car.y, a[0], a[1], b[0], b[1]);
  return [[s.x, s.y], ...route.path.slice(i + 1)];
}

/** Re-plan from where the car is (only from a road: a car on a lawn has no graph position).
 *  Returns the new route, or null to keep the old one. */
export function replan(world: World, route: NavRoute, car: Car, notables: readonly Notable[]) {
  if (!onRoad(world, car.x, car.y)) return null;
  return planRoute(world, [car.x, car.y], route.dest, route.destLabel, route.placeId, notables);
}

// ---------------------------------------------------------------------------------------------
// notables: what is worth a name on the HUD
// ---------------------------------------------------------------------------------------------

export type NotableKind = 'landmark' | 'park' | 'station' | 'place';

export interface Notable {
  id: string;
  label: string;
  x: number;
  y: number;
  /** Where a 3D label floats (metres above ground). */
  h: number;
  kind: NotableKind;
  /** The place, when the notable is one of the story's places. */
  placeId: string | null;
  place?: Place;
}

const NOTABLE_KINDS = new Set([
  'worship',
  'church',
  'mosque',
  'temple',
  'courthouse',
  'public',
  'government',
  'hotel',
  'stadium',
  'museum',
  'historic',
  'club',
  'hospital',
  'school',
  'university',
  'college',
  'community_centre',
  'station',
  'train_station',
  'theatre',
  'cinema',
  'library',
  'mall',
]);

/** Is this building something a driver would recognise by name? */
export function isNotable(b: Building): boolean {
  if (!b.n) return false;
  if (b.lm) return true;
  if (NOTABLE_KINDS.has(b.k)) return true;
  return polygonArea(b.p) >= 900 || b.h >= 30;
}

export interface NotableIndex {
  all: Notable[];
  hash: SpatialHash<Notable>;
}

/** Everything worth a label: landmark + notable buildings (place buildings take the place's
 *  name), named parks and pitches, stations and attractions, and the places themselves. */
export function buildNotables(
  world: World,
  places: readonly Place[],
  labelOverride: (id: string) => string | undefined = () => undefined
): NotableIndex {
  const all: Notable[] = [];
  const byBuilding = new Map<string, Place>();
  for (const p of places) byBuilding.set(p.building.id, p);
  for (const p of places) {
    const c = world.buildingCentroid.get(p.building)!;
    all.push({
      id: `place:${p.id}`,
      label: p.label,
      x: c[0],
      y: c[1],
      h: p.building.h + 2,
      kind: 'place',
      placeId: p.id,
      place: p,
    });
  }
  const seen = new Set<string>();
  for (const b of world.district.buildings) {
    if (byBuilding.has(b.id) || !isNotable(b)) continue;
    const label = labelOverride(b.id) ?? b.n;
    const key = label.toLowerCase();
    if (seen.has(key)) continue; // a campus of same-named blocks is one label
    seen.add(key);
    const c = world.buildingCentroid.get(b)!;
    all.push({
      id: `b:${b.id}`,
      label,
      x: c[0],
      y: c[1],
      h: b.h + 2,
      kind: 'landmark',
      placeId: null,
    });
  }
  for (const a of world.district.areas) {
    if (!a.n || a.k === 'water') continue;
    const key = a.n.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const c = centroid(a.p);
    all.push({ id: `a:${a.id}`, label: a.n, x: c[0], y: c[1], h: 6, kind: 'park', placeId: null });
  }
  for (const p of world.district.pois) {
    if (p.k !== 'station' && p.k !== 'attraction' && p.k !== 'museum') continue;
    const key = p.n.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    all.push({
      id: `p:${p.id}`,
      label: p.n,
      x: p.x,
      y: p.y,
      h: p.k === 'station' ? 14 : 8,
      kind: p.k === 'station' ? 'station' : 'landmark',
      placeId: null,
    });
  }
  const [minX, minY, maxX] = world.district.bbox;
  const cell = 64;
  const pad = 200;
  const hash = new SpatialHash<Notable>(
    cell,
    minX - pad,
    minY - pad,
    Math.ceil((maxX - minX + 2 * pad) / cell) + 1
  );
  for (const n of all) hash.insert(n, [n.x, n.y, n.x, n.y]);
  return { all, hash };
}

export type Bearing = 'ahead' | 'left' | 'right' | 'behind';

/** Where a point is from the driver's seat. */
export function bearingFrom(car: Car, x: number, y: number): Bearing {
  const d = angleDiff(car.heading, Math.atan2(y - car.y, x - car.x));
  const a = Math.abs(d);
  if (a < Math.PI / 6) return 'ahead';
  if (a > (5 * Math.PI) / 6) return 'behind';
  return d > 0 ? 'right' : 'left';
}

export interface NearbyItem {
  notable: Notable;
  distance: number;
  bearing: Bearing;
}

/** The closest notables around the car, nearest first; places rank ahead of scenery at equal
 *  distance so a neighbour's garage is never pushed out by a church. */
export function nearbyOf(
  index: NotableIndex,
  car: Car,
  radius = 450,
  max = 5,
  skipPlaceId: string | null = null
): NearbyItem[] {
  const out: NearbyItem[] = [];
  for (const n of index.hash.query(
    car.x - radius,
    car.y - radius,
    car.x + radius,
    car.y + radius
  )) {
    if (skipPlaceId && n.placeId === skipPlaceId) continue;
    const d = dist(car.x, car.y, n.x, n.y);
    if (d > radius) continue;
    out.push({ notable: n, distance: d, bearing: bearingFrom(car, n.x, n.y) });
  }
  out.sort((p, q) => rank(p) - rank(q));
  return out.slice(0, max);
}

function rank(i: NearbyItem): number {
  return i.distance * (i.notable.kind === 'place' ? 0.6 : 1);
}

/** "80 m", "1.2 km". */
export function formatDistance(m: number): string {
  if (m < 1000) return `${Math.max(5, Math.round(m / 5) * 5)} m`;
  return `${(m / 1000).toFixed(m < 10_000 ? 1 : 0)} km`;
}
