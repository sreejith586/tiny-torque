// The city as a thing to drive in (MV-W14-02, pure): a road graph for routing and the "on road"
// feel, spatial indexes for buildings (collision, culling) and road segments (nearest road),
// and the car's physics. Nothing here touches the DOM; render.ts paints it, DriveMap drives it.
import {
  SpatialHash,
  centroid,
  dist,
  pointInPolygon,
  polygonBounds,
  segmentDistance,
} from './geom';
import type { Building, District, Point, Road } from './types';

export interface RoadSegment {
  road: Road;
  /** Graph node ids at each end. */
  a: number;
  b: number;
  ax: number;
  ay: number;
  bx: number;
  by: number;
  len: number;
}

export interface GraphNode {
  id: number;
  x: number;
  y: number;
  /** Outgoing edges: [neighbour node id, length, segment]. */
  edges: Array<[number, number, RoadSegment]>;
}

export interface World {
  district: District;
  nodes: GraphNode[];
  segments: RoadSegment[];
  buildingHash: SpatialHash<Building>;
  segmentHash: SpatialHash<RoadSegment>;
  buildingBounds: Map<Building, [number, number, number, number]>;
  buildingCentroid: Map<Building, Point>;
}

const CELL = 48;

/** Build the indexes. Roads tagged as tunnels still join the graph (underpasses are driven). */
export function buildWorld(district: District): World {
  const [minX, minY, maxX] = district.bbox;
  const pad = 200;
  const cols = Math.ceil((maxX - minX + 2 * pad) / CELL) + 1;
  const buildingHash = new SpatialHash<Building>(CELL, minX - pad, minY - pad, cols);
  const segmentHash = new SpatialHash<RoadSegment>(CELL, minX - pad, minY - pad, cols);
  const buildingBounds = new Map<Building, [number, number, number, number]>();
  const buildingCentroid = new Map<Building, Point>();
  for (const b of district.buildings) {
    const bounds = polygonBounds(b.p);
    buildingBounds.set(b, bounds);
    buildingCentroid.set(b, centroid(b.p));
    buildingHash.insert(b, bounds);
  }

  // graph nodes: shared coordinates (rounded to 0.1 m) become one node — OSM ways meet at nodes
  const nodeByKey = new Map<string, number>();
  const nodes: GraphNode[] = [];
  const nodeFor = (x: number, y: number): number => {
    const k = `${Math.round(x * 10)},${Math.round(y * 10)}`;
    let id = nodeByKey.get(k);
    if (id === undefined) {
      id = nodes.length;
      nodeByKey.set(k, id);
      nodes.push({ id, x, y, edges: [] });
    }
    return id;
  };
  const segments: RoadSegment[] = [];
  for (const road of district.roads) {
    for (let i = 0; i < road.p.length - 1; i++) {
      const [ax, ay] = road.p[i]!;
      const [bx, by] = road.p[i + 1]!;
      const len = dist(ax, ay, bx, by);
      if (len < 0.05) continue;
      const a = nodeFor(ax, ay);
      const b = nodeFor(bx, by);
      const seg: RoadSegment = { road, a, b, ax, ay, bx, by, len };
      segments.push(seg);
      nodes[a]!.edges.push([b, len, seg]);
      // one-way roads still get a reverse edge for routing at a penalty: the autopilot is not a
      // traffic-rules engine, and a dead end would feel like a bug
      nodes[b]!.edges.push([a, road.o ? len * 4 : len, seg]);
      segmentHash.insert(seg, [
        Math.min(ax, bx),
        Math.min(ay, by),
        Math.max(ax, bx),
        Math.max(ay, by),
      ]);
    }
  }
  // T-junctions the data lost: a way that ends on another way's edge without a shared node
  // (OSM tagging gaps, or a node the pipeline dropped) joins the graph here — the car can drive
  // into that street, so the router must be able to as well
  for (const node of nodes) {
    if (node.edges.length !== 1) continue;
    const own = node.edges[0]![2].road;
    for (const seg of segmentHash.query(node.x - 2, node.y - 2, node.x + 2, node.y + 2)) {
      if (seg.road === own || seg.a === node.id || seg.b === node.id) continue;
      const s = segmentDistance(node.x, node.y, seg.ax, seg.ay, seg.bx, seg.by);
      if (s.d2 > 1.5 * 1.5) continue;
      for (const other of [seg.a, seg.b]) {
        const o = nodes[other]!;
        const len = Math.max(0.1, dist(node.x, node.y, o.x, o.y));
        node.edges.push([other, len, seg]);
        o.edges.push([node.id, len, seg]);
      }
    }
  }
  return { district, nodes, segments, buildingHash, segmentHash, buildingBounds, buildingCentroid };
}

export interface RoadFix {
  seg: RoadSegment;
  x: number;
  y: number;
  /** Distance from the query point to the carriageway centreline. */
  d: number;
  t: number;
}

/** The nearest road segment within `r` metres (searches outwards in rings of cells). */
export function nearestRoad(world: World, x: number, y: number, r = 60): RoadFix | null {
  let best: RoadFix | null = null;
  const cands = world.segmentHash.query(x - r, y - r, x + r, y + r);
  for (const seg of cands) {
    const s = segmentDistance(x, y, seg.ax, seg.ay, seg.bx, seg.by);
    const d = Math.sqrt(s.d2);
    if (d <= r && (!best || d < best.d)) best = { seg, x: s.x, y: s.y, d, t: s.t };
  }
  return best;
}

/** Buildings whose bounds contain the point, then exact polygon test. */
export function buildingAt(world: World, x: number, y: number): Building | null {
  for (const b of world.buildingHash.query(x, y, x, y)) {
    const bb = world.buildingBounds.get(b)!;
    if (x < bb[0] || x > bb[2] || y < bb[1] || y > bb[3]) continue;
    if (pointInPolygon(x, y, b.p)) return b;
  }
  return null;
}

export function insideBounds(world: World, x: number, y: number): boolean {
  const [minX, minY, maxX, maxY] = world.district.bbox;
  return x >= minX && x <= maxX && y >= minY && y <= maxY;
}

// ---------------------------------------------------------------------------------------------
// routing (A* on the road graph; endpoints snap to the nearest segment)
// ---------------------------------------------------------------------------------------------

class MinHeap {
  private h: Array<[number, number]> = [];
  push(k: number, v: number) {
    const h = this.h;
    h.push([k, v]);
    let i = h.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (h[p]![0] <= h[i]![0]) break;
      [h[p], h[i]] = [h[i]!, h[p]!];
      i = p;
    }
  }
  pop(): [number, number] | undefined {
    const h = this.h;
    if (!h.length) return undefined;
    const top = h[0]!;
    const last = h.pop()!;
    if (h.length) {
      h[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < h.length && h[l]![0] < h[m]![0]) m = l;
        if (r < h.length && h[r]![0] < h[m]![0]) m = r;
        if (m === i) break;
        [h[m], h[i]] = [h[i]!, h[m]!];
        i = m;
      }
    }
    return top;
  }
  get size() {
    return this.h.length;
  }
}

/** Shortest road route from one world point to another: a polyline of waypoints in metres, from
 *  the start's snap point to the end's snap point. Null when either point is far from a road or
 *  the two are not connected. */
export function routeBetween(world: World, from: Point, to: Point): Point[] | null {
  const s = nearestRoad(world, from[0], from[1]);
  const e = nearestRoad(world, to[0], to[1]);
  if (!s || !e) return null;
  if (s.seg === e.seg)
    return [
      [s.x, s.y],
      [e.x, e.y],
    ];
  const goalNodes = new Map<number, number>([
    [e.seg.a, dist(e.x, e.y, e.seg.ax, e.seg.ay)],
    [e.seg.b, dist(e.x, e.y, e.seg.bx, e.seg.by)],
  ]);
  const startNodes: Array<[number, number]> = [
    [s.seg.a, dist(s.x, s.y, s.seg.ax, s.seg.ay)],
    [s.seg.b, dist(s.x, s.y, s.seg.bx, s.seg.by)],
  ];
  const h = (id: number) => dist(world.nodes[id]!.x, world.nodes[id]!.y, e.x, e.y);
  const g = new Map<number, number>();
  const prev = new Map<number, number>();
  const open = new MinHeap();
  for (const [id, d] of startNodes) {
    g.set(id, d);
    open.push(d + h(id), id);
  }
  const closed = new Set<number>();
  let found: number | null = null;
  let guard = 0;
  while (open.size && guard++ < 200_000) {
    const [, id] = open.pop()!;
    if (closed.has(id)) continue;
    closed.add(id);
    if (goalNodes.has(id)) {
      found = id;
      break;
    }
    const gi = g.get(id)!;
    for (const [nb, len] of world.nodes[id]!.edges) {
      if (closed.has(nb)) continue;
      const ng = gi + len;
      if (ng < (g.get(nb) ?? Infinity)) {
        g.set(nb, ng);
        prev.set(nb, id);
        open.push(ng + h(nb), nb);
      }
    }
  }
  if (found === null) return null;
  const chain: number[] = [];
  for (let id: number | undefined = found; id !== undefined; id = prev.get(id)) chain.push(id);
  chain.reverse();
  const pts: Point[] = [
    [s.x, s.y],
    ...chain.map((id) => [world.nodes[id]!.x, world.nodes[id]!.y] as Point),
    [e.x, e.y],
  ];
  // drop a first/last waypoint that doubles back onto the snap point
  return pts;
}

// ---------------------------------------------------------------------------------------------
// the car
// ---------------------------------------------------------------------------------------------

export interface Car {
  x: number;
  y: number;
  /** Radians, 0 = east, π/2 = south. */
  heading: number;
  /** m/s, signed. */
  speed: number;
}

export interface Controls {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
}

export const CAR = {
  maxSpeed: 17, // m/s ≈ 61 km/h
  offRoadSpeed: 7,
  reverseSpeed: 5,
  accel: 8,
  brake: 16,
  drag: 4,
  turnRate: 2.6, // rad/s at low speed; tightens with speed below
  /** Half-length / half-width of the collision footprint, metres. */
  halfL: 2.1,
  halfW: 0.95,
  /** Arrival radius at a place's door, metres. */
  arrive: 12,
} as const;

/** Is the car's centre on (or near) the carriageway of the nearest road? */
export function onRoad(world: World, x: number, y: number): RoadFix | null {
  const fix = nearestRoad(world, x, y, 30);
  if (!fix) return null;
  return fix.d <= fix.seg.road.w / 2 + 2.5 ? fix : null;
}

/** Would the car's footprint (or its centre) sit inside a building or outside the district? */
export function blocked(world: World, x: number, y: number, heading: number): boolean {
  if (!insideBounds(world, x, y)) return true;
  const c = Math.cos(heading);
  const s = Math.sin(heading);
  // four corners + nose
  const pts: Array<[number, number]> = [
    [x + c * CAR.halfL - s * CAR.halfW, y + s * CAR.halfL + c * CAR.halfW],
    [x + c * CAR.halfL + s * CAR.halfW, y + s * CAR.halfL - c * CAR.halfW],
    [x - c * CAR.halfL - s * CAR.halfW, y - s * CAR.halfL + c * CAR.halfW],
    [x - c * CAR.halfL + s * CAR.halfW, y - s * CAR.halfL - c * CAR.halfW],
    [x, y],
  ];
  return pts.some(([px, py]) => buildingAt(world, px, py) !== null);
}

/** One physics step. Buildings are walls; off-road is slow; the district edge is a wall. */
export function stepCar(world: World, car: Car, controls: Controls, dt: number): Car {
  let { x, y, heading, speed } = car;
  const road = onRoad(world, x, y);
  const cap = road ? CAR.maxSpeed : CAR.offRoadSpeed;
  const steer = (controls.left ? -1 : 0) + (controls.right ? 1 : 0);
  if (controls.up) speed = Math.min(cap, speed + CAR.accel * dt);
  else if (controls.down) {
    speed =
      speed > 0.1
        ? Math.max(0, speed - CAR.brake * dt)
        : Math.max(-CAR.reverseSpeed, speed - CAR.accel * 0.7 * dt);
  } else {
    const drag = road ? CAR.drag : CAR.drag * 2;
    if (speed > 0) speed = Math.max(0, speed - drag * dt);
    else if (speed < 0) speed = Math.min(0, speed + drag * dt);
  }
  if (speed > cap) speed = Math.max(cap, speed - CAR.brake * dt); // left the road at speed
  if (steer !== 0 && Math.abs(speed) > 0.3) {
    const factor = Math.min(1, Math.abs(speed) / 4) * (1 / (1 + Math.abs(speed) / 14));
    heading += steer * CAR.turnRate * factor * dt * Math.sign(speed);
  }
  const nx = x + Math.cos(heading) * speed * dt;
  const ny = y + Math.sin(heading) * speed * dt;
  // already overlapping something (a stale saved spot, a door hard against a wall): let the car
  // drive out instead of pinning it there forever
  const stuck = blocked(world, x, y, heading);
  if (stuck || !blocked(world, nx, ny, heading)) {
    x = nx;
    y = ny;
  } else if (!blocked(world, nx, y, heading) && Math.abs(nx - x) > 1e-4) {
    x = nx;
    speed *= 0.4;
  } else if (!blocked(world, x, ny, heading) && Math.abs(ny - y) > 1e-4) {
    y = ny;
    speed *= 0.4;
  } else {
    speed = -speed * 0.15; // a soft bounce off the wall
    if (Math.abs(speed) < 0.5) speed = 0;
  }
  return { x, y, heading, speed };
}

/** Follow a route: aim at the next waypoint, slow for corners and the end. Null when done. */
export function autopilot(
  car: Car,
  route: readonly Point[],
  index: number
): { controls: Controls; index: number } | null {
  let i = index;
  while (i < route.length && dist(car.x, car.y, route[i]![0], route[i]![1]) < 4) i++;
  if (i >= route.length) return null;
  const [tx, ty] = route[i]!;
  const want = Math.atan2(ty - car.y, tx - car.x);
  let diff = want - car.heading;
  while (diff > Math.PI) diff -= 2 * Math.PI;
  while (diff < -Math.PI) diff += 2 * Math.PI;
  const last = i === route.length - 1;
  const near = dist(car.x, car.y, tx, ty);
  // look ahead: how sharp is the next turn?
  let bend = 0;
  if (i + 1 < route.length) {
    const [nx, ny] = route[i + 1]!;
    let a = Math.atan2(ny - ty, nx - tx) - want;
    while (a > Math.PI) a -= 2 * Math.PI;
    while (a < -Math.PI) a += 2 * Math.PI;
    bend = Math.abs(a);
  }
  const targetSpeed = last
    ? Math.min(CAR.maxSpeed, Math.max(2.5, near * 0.6))
    : bend > 0.9 && near < 18
      ? 5
      : bend > 0.4 && near < 14
        ? 9
        : CAR.maxSpeed;
  const controls: Controls = {
    up: car.speed < targetSpeed - 0.3,
    down: car.speed > targetSpeed + 1.5,
    left: diff < -0.06,
    right: diff > 0.06,
  };
  if (Math.abs(diff) > 1.3 && car.speed > 4) {
    controls.up = false;
    controls.down = true;
  }
  return { controls, index: i };
}
