// Street life (MV-W14-04, pure): a few dozen vehicles wandering the road graph — BMTC buses,
// autos, cars — deterministic from a seed, nothing shared, nothing server-side. They are scenery
// with motion: no collisions with the player, no rules of the road beyond "drive on the left".
import { dist, rng } from './geom';
import { TRAFFIC_PAINTS } from './palette';
import type { Point } from './types';
import type { RoadSegment, World } from './world';
import type { ShapeKey } from '../gl/carShapes';

export type VehicleKind = 'bus' | 'auto' | 'car';

/** What the fleet's cars are shaped like (W16-07): mostly the small sedans and hatches of a
 *  Bengaluru street, the odd SUV, van, pickup, a Mini, a Beetle. */
const CAR_SHAPES: ShapeKey[] = [
  'sedan',
  'hatch',
  'sedan',
  'suv',
  'hatch',
  'sedan',
  'suv',
  'van',
  'hatch',
  'mini',
  'pickup',
  'coupe',
  'beetle',
  'jimny',
];

export interface Vehicle {
  kind: VehicleKind;
  /** Colour variant index (the far-away box LOD). */
  v: number;
  /** The diecast shape when close (bus / auto for the other kinds). */
  shape: ShapeKey;
  /** Body paint, hex; null = the city palette's bus blue / auto yellow. */
  paint: string | null;
  /** Metres travelled: turns the wheels. */
  odo: number;
  seg: RoadSegment;
  /** Travelling a → b when true. */
  forward: boolean;
  /** 0…1 along the segment. */
  t: number;
  speed: number;
  x: number;
  y: number;
  heading: number;
}

const SPEED: Record<string, number> = {
  trunk: 12,
  primary: 10,
  primary_link: 8,
  secondary: 9,
  secondary_link: 7,
  tertiary: 8,
  residential: 5.5,
  unclassified: 5.5,
  living_street: 4,
  pedestrian: 3,
};

const KIND_SPEED: Record<VehicleKind, number> = { bus: 0.8, auto: 0.9, car: 1 };

function place(v: Vehicle) {
  const s = v.seg;
  const t = v.forward ? v.t : 1 - v.t;
  const ax = v.forward ? s.ax : s.bx;
  const ay = v.forward ? s.ay : s.by;
  const bx = v.forward ? s.bx : s.ax;
  const by = v.forward ? s.by : s.ay;
  const heading = Math.atan2(by - ay, bx - ax);
  // keep left: offset to the vehicle's left of the travel direction
  const off = Math.min(3, s.road.w / 4);
  v.x = ax + (bx - ax) * v.t + Math.sin(heading) * -off * -1;
  v.y = ay + (by - ay) * v.t - Math.cos(heading) * -off * -1;
  v.heading = heading;
  void t;
}

export function spawnVehicles(world: World, near: Point, count: number, seed: number): Vehicle[] {
  const r = rng(seed);
  const cands = world.segmentHash
    .query(near[0] - 350, near[1] - 350, near[0] + 350, near[1] + 350)
    .filter(
      (s) => s.len > 8 && !s.road.t && s.road.c !== 'pedestrian' && s.road.c !== 'living_street'
    );
  const out: Vehicle[] = [];
  if (!cands.length) return out;
  for (let i = 0; i < count; i++) {
    const seg = cands[Math.floor(r() * cands.length)]!;
    const kindRoll = r();
    const kind: VehicleKind = kindRoll < 0.12 ? 'bus' : kindRoll < 0.5 ? 'auto' : 'car';
    const v: Vehicle = {
      kind,
      v: Math.floor(r() * 7),
      shape:
        kind === 'bus'
          ? 'bus'
          : kind === 'auto'
            ? 'auto'
            : CAR_SHAPES[Math.floor(r() * CAR_SHAPES.length)]!,
      paint: kind === 'car' ? TRAFFIC_PAINTS[Math.floor(r() * TRAFFIC_PAINTS.length)]! : null,
      odo: r() * 10,
      seg,
      forward: seg.road.o ? true : r() < 0.5,
      t: r(),
      speed: (SPEED[seg.road.c] ?? 6) * KIND_SPEED[kind] * (0.8 + r() * 0.4),
      x: 0,
      y: 0,
      heading: 0,
    };
    place(v);
    out.push(v);
  }
  return out;
}

/** Advance every vehicle; at a node pick the next edge (prefer going straight, never U-turn
 *  unless it is a dead end); respawn vehicles that wandered far from `near`. */
export function stepVehicles(
  world: World,
  vehicles: Vehicle[],
  dt: number,
  near: Point,
  r: () => number
): void {
  for (let i = 0; i < vehicles.length; i++) {
    const v = vehicles[i]!;
    v.t += (v.speed * dt) / v.seg.len;
    v.odo += v.speed * dt;
    while (v.t >= 1) {
      const over = (v.t - 1) * v.seg.len;
      const endNode = v.forward ? v.seg.b : v.seg.a;
      const node = world.nodes[endNode]!;
      const cameFrom = v.seg;
      const options = node.edges.filter(
        ([, , s]) => s !== cameFrom && !s.road.t && !(s.road.o && s.b === endNode)
      );
      let next: RoadSegment;
      if (options.length === 0) {
        next = cameFrom; // dead end: turn around
        v.forward = !v.forward;
      } else {
        // prefer the straightest continuation
        let best = options[0]!;
        let bestScore = -Infinity;
        for (const opt of options) {
          const s = opt[2];
          const goesForward = s.a === endNode;
          const hx = goesForward ? s.bx - s.ax : s.ax - s.bx;
          const hy = goesForward ? s.by - s.ay : s.ay - s.by;
          const h = Math.atan2(hy, hx);
          let d = Math.abs(h - v.heading);
          while (d > Math.PI) d = Math.abs(d - 2 * Math.PI);
          const score = -d + r() * 0.9;
          if (score > bestScore) {
            bestScore = score;
            best = opt;
          }
        }
        next = best[2];
        v.forward = next.a === endNode;
      }
      v.seg = next;
      v.t = Math.min(0.999, over / next.len);
      v.speed = (SPEED[next.road.c] ?? 6) * KIND_SPEED[v.kind] * (0.85 + r() * 0.3);
    }
    place(v);
    if (dist(v.x, v.y, near[0], near[1]) > 650) {
      const fresh = spawnVehicles(world, near, 1, Math.floor(r() * 1e9));
      if (fresh[0]) vehicles[i] = fresh[0];
    }
  }
}
