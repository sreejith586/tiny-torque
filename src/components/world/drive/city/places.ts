// Places on the real map (MV-W14-02, pure): the story's destinations are real buildings. Fixed
// civic places (clubhouse, shop, workshop, market) come from the district config by OSM id with
// a by-name fallback; collectors' garages are picked deterministically from mid-size buildings
// near the main streets, so a handle always lands on the same door.
import { dist, hash32, polygonArea } from './geom';
import type { Building, Point } from './types';
import { nearestRoad, type World } from './world';

export type PlaceKind = 'home' | 'neighbour' | 'clubhouse' | 'shop' | 'workshop' | 'market';

export interface Place {
  id: string;
  kind: PlaceKind;
  building: Building;
  /** Where the car "arrives": the nearest road point to the building. */
  door: Point;
  label: string;
  subtitle: string | null;
  href: string;
  action: string;
  handle?: string;
  live?: boolean;
}

export interface CivicPlaceSpec {
  /** Preferred building id (as the district file has it, e.g. "w111997549"). */
  id?: string;
  /** Fallback: the first building whose name contains this (case-insensitive). */
  name?: string;
  /** Last resort: the largest building with this kind. */
  kind?: string;
}

export interface DistrictConfig {
  id: string;
  clubhouse: CivicPlaceSpec;
  shop: CivicPlaceSpec;
  workshop: CivicPlaceSpec;
  market: CivicPlaceSpec;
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

export interface PlacesInput {
  viewerId: string;
  home: { name: string; level: number };
  neighbours: NeighbourInput[];
  meetups: MeetupInput[];
  flags: { shop: boolean; meetups: boolean; market: boolean };
  hrefSuffix?: string;
}

function findCivic(
  world: World,
  spec: CivicPlaceSpec,
  taken: ReadonlySet<string>
): Building | null {
  const bs = world.district.buildings.filter((b) => !taken.has(b.id));
  if (spec.id) {
    const b = bs.find((x) => x.id === spec.id);
    if (b) return b;
  }
  if (spec.name) {
    const n = spec.name.toLowerCase();
    const b = bs.find((x) => x.n.toLowerCase().includes(n));
    if (b) return b;
  }
  if (spec.kind) {
    let best: Building | null = null;
    let bestA = 0;
    for (const b of bs) {
      if (b.k !== spec.kind) continue;
      const a = polygonArea(b.p);
      if (a > bestA) {
        best = b;
        bestA = a;
      }
    }
    return best;
  }
  return null;
}

/** Buildings a collector's garage may sit in: mid-size, not landmarks, within reach of a road. */
export function garageCandidates(world: World): Building[] {
  const out: Array<[Building, number]> = [];
  for (const b of world.district.buildings) {
    if (b.lm) continue;
    const a = polygonArea(b.p);
    if (a < 90 || a > 900) continue;
    if (
      !['house', 'residential', 'apartments', 'generic', 'commercial', 'retail', 'yes'].includes(
        b.k
      )
    )
      continue;
    const c = world.buildingCentroid.get(b)!;
    const road = nearestRoad(world, c[0], c[1], 40);
    if (!road) continue;
    // a garage opens onto a street a car can actually use: not a lane, not a footpath
    if (
      road.seg.road.w < 6.5 ||
      road.seg.road.c === 'living_street' ||
      road.seg.road.c === 'pedestrian'
    )
      continue;
    out.push([b, a]);
  }
  // stable order independent of file order: by id
  out.sort((p, q) => (p[0].id < q[0].id ? -1 : 1));
  return out.map((p) => p[0]);
}

export function doorOf(world: World, b: Building): Point {
  const c = world.buildingCentroid.get(b)!;
  const road = nearestRoad(world, c[0], c[1], 80);
  return road ? [road.x, road.y] : c;
}

/** Deterministic pick for a user id among the candidates (never the same as `taken`). */
export function pickGarage(
  candidates: readonly Building[],
  userId: string,
  taken: Set<string>
): Building | null {
  if (!candidates.length) return null;
  const start = hash32(userId) % candidates.length;
  for (let k = 0; k < candidates.length; k++) {
    const b = candidates[(start + k) % candidates.length]!;
    if (!taken.has(b.id)) return b;
  }
  return candidates[start]!;
}

export function placeTown(world: World, config: DistrictConfig, input: PlacesInput): Place[] {
  const sfx = input.hrefSuffix ?? '';
  const places: Place[] = [];
  const taken = new Set<string>();
  const civic = (kind: 'clubhouse' | 'shop' | 'workshop' | 'market') => {
    const b = findCivic(world, config[kind], taken);
    if (b) taken.add(b.id);
    return b;
  };
  const club = civic('clubhouse');
  const shop = civic('shop');
  const workshop = civic('workshop');
  const market = civic('market');
  const candidates = garageCandidates(world);

  const home = pickGarage(candidates, input.viewerId, taken);
  if (home) {
    taken.add(home.id);
    places.push({
      id: 'home',
      kind: 'home',
      building: home,
      door: doorOf(world, home),
      label: input.home.name,
      subtitle: home.n ? `Your garage · ${home.n}` : 'Your garage',
      href: `/world/garage${sfx}`,
      action: 'Arrange garage',
    });
  }
  for (const g of input.neighbours) {
    const b = pickGarage(candidates, g.userId, taken);
    if (!b) break;
    taken.add(b.id);
    places.push({
      id: `g:${g.userId}`,
      kind: 'neighbour',
      building: b,
      door: doorOf(world, b),
      label: g.name,
      subtitle: `@${g.handle}${g.city ? ` · ${g.city}` : ''}`,
      href: `/world/g/${g.handle}${sfx}`,
      action: 'Visit garage',
      handle: g.handle,
    });
  }
  const live = input.meetups.find((m) => m.status === 'live') ?? null;
  const next = live ?? input.meetups.find((m) => m.status === 'scheduled') ?? null;
  if (club && input.flags.meetups) {
    places.push({
      id: 'clubhouse',
      kind: 'clubhouse',
      building: club,
      door: doorOf(world, club),
      label: club.n ? `Clubhouse · ${club.n}` : 'Clubhouse',
      subtitle: live
        ? `${live.title} · live now`
        : next
          ? `Next: ${next.title}`
          : 'No meetups coming up',
      href: next ? `/world/meetups/${next.id}${sfx}` : `/world/meetups${sfx}`,
      action: live ? 'Join the room' : next ? 'See the meetup' : 'Meetups',
      live: live !== null,
    });
  }
  if (shop && input.flags.shop) {
    places.push({
      id: 'shop',
      kind: 'shop',
      building: shop,
      door: doorOf(world, shop),
      label: shop.n ? `World shop · ${shop.n}` : 'World shop',
      subtitle: 'Levels, themes, decor',
      href: `/world/shop${sfx}`,
      action: 'Shop',
    });
  }
  if (workshop) {
    places.push({
      id: 'workshop',
      kind: 'workshop',
      building: workshop,
      door: doorOf(world, workshop),
      label: workshop.n ? `Workshop · ${workshop.n}` : 'Workshop',
      subtitle: 'Scan or add a car',
      href: `/garage/add${sfx}`,
      action: 'Add a car',
    });
  }
  if (market && input.flags.market) {
    places.push({
      id: 'market',
      kind: 'market',
      building: market,
      door: doorOf(world, market),
      label: market.n ? `Sunday market · ${market.n}` : 'Sunday market',
      subtitle: 'Cars for sale and trade',
      href: `/market${sfx}`,
      action: 'Browse the market',
    });
  }
  return places;
}

/** Where a story step points (by the event its rule counts). */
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

/** The step's destination: the first of its kind not driven to yet this session, else the
 *  nearest of its kind to the car. */
export function placeForStep(
  places: readonly Place[],
  event: string,
  visited: ReadonlySet<string>,
  from?: Point
): Place | null {
  const kind = placeKindForEvent(event);
  const cands = places.filter((p) => p.kind === kind);
  if (!cands.length) return null;
  const fresh = cands.filter((p) => !visited.has(p.id));
  const pool = fresh.length ? fresh : cands;
  if (!from) return pool[0]!;
  return pool.reduce((best, p) =>
    dist(from[0], from[1], p.door[0], p.door[1]) <
    dist(from[0], from[1], best.door[0], best.door[1])
      ? p
      : best
  );
}

/** The place whose door the (slow) car is at. */
export function arrivedAt(
  places: readonly Place[],
  x: number,
  y: number,
  speed: number,
  radius: number
): Place | null {
  if (Math.abs(speed) > 2.5) return null;
  let best: Place | null = null;
  let bestD = radius;
  for (const p of places) {
    const d = dist(x, y, p.door[0], p.door[1]);
    if (d < bestD) {
      best = p;
      bestD = d;
    }
  }
  return best;
}
