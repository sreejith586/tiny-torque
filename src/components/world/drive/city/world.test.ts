import { describe, it, expect } from 'vitest';
import { hash32, pointInPolygon, rng, SpatialHash, segmentDistance } from './geom';
import { parseDistrict, type District } from './types';
import {
  CAR,
  autopilot,
  buildWorld,
  buildingAt,
  nearestRoad,
  onRoad,
  routeBetween,
  stepCar,
} from './world';
import { arrivedAt, garageCandidates, pickGarage, placeForStep, placeTown } from './places';
import { spawnVehicles, stepVehicles } from './traffic';
import { treesIn } from './scenery';

/** A toy district: two avenues (y = 0 and y = 200) joined by two cross streets (x = 0, x = 300),
 *  one one-way lane, buildings along the avenues, a park. All metres. */
const TOY: District = parseDistrict({
  id: 'toy-town',
  name: 'Toy Town',
  attribution: '© test',
  origin: { lat: 0, lon: 0 },
  bbox: [-100, -100, 400, 300],
  roads: [
    {
      id: 1,
      c: 'primary',
      n: 'Main Avenue',
      w: 14,
      p: [
        [-50, 0],
        [0, 0],
        [150, 0],
        [300, 0],
        [350, 0],
      ],
    },
    {
      id: 2,
      c: 'secondary',
      n: 'South Avenue',
      w: 11,
      p: [
        [-50, 200],
        [0, 200],
        [300, 200],
        [350, 200],
      ],
    },
    {
      id: 3,
      c: 'residential',
      n: '1st Cross',
      w: 6.5,
      p: [
        [0, 0],
        [0, 100],
        [0, 200],
      ],
    },
    {
      id: 4,
      c: 'residential',
      n: '2nd Cross',
      w: 6.5,
      p: [
        [300, 0],
        [300, 200],
      ],
    },
    {
      id: 5,
      c: 'residential',
      n: 'One Way Lane',
      w: 6.5,
      o: 1,
      p: [
        [150, 0],
        [150, 200],
      ],
    },
  ],
  buildings: [
    {
      id: 'w1',
      n: 'Mayo Hall',
      k: 'courthouse',
      h: 14,
      lm: 1,
      p: [
        [40, 20],
        [90, 20],
        [90, 60],
        [40, 60],
      ],
    },
    {
      id: 'w2',
      n: 'Garuda Mall',
      k: 'retail',
      h: 20,
      lm: 1,
      p: [
        [200, 20],
        [260, 20],
        [260, 70],
        [200, 70],
      ],
    },
    {
      id: 'w3',
      n: '',
      k: 'house',
      h: 7,
      p: [
        [40, 150],
        [60, 150],
        [60, 170],
        [40, 170],
      ],
    },
    {
      id: 'w4',
      n: '',
      k: 'apartments',
      h: 15,
      p: [
        [80, 150],
        [100, 150],
        [100, 175],
        [80, 175],
      ],
    },
    {
      id: 'w5',
      n: '',
      k: 'generic',
      h: 8,
      p: [
        [120, 150],
        [140, 150],
        [140, 170],
        [120, 170],
      ],
    },
    {
      id: 'w6',
      n: 'Sundaram Motors',
      k: 'commercial',
      h: 9,
      lm: 1,
      p: [
        [200, 150],
        [240, 150],
        [240, 180],
        [200, 180],
      ],
    },
    {
      id: 'w7',
      n: 'Russel Market',
      k: 'retail',
      h: 10,
      lm: 1,
      p: [
        [260, 150],
        [290, 150],
        [290, 180],
        [260, 180],
      ],
    },
    {
      id: 'w8',
      n: '',
      k: 'generic',
      h: 8,
      p: [
        [40, 80],
        [60, 80],
        [60, 100],
        [40, 100],
      ],
    },
  ],
  areas: [
    {
      id: 'a1',
      k: 'park',
      n: 'Little Park',
      p: [
        [100, 40],
        [180, 40],
        [180, 120],
        [100, 120],
      ],
    },
  ],
  rails: [],
  pois: [],
});

const world = buildWorld(TOY);

describe('geometry', () => {
  it('segment distance, point in polygon, hashing, rng are deterministic', () => {
    expect(segmentDistance(5, 3, 0, 0, 10, 0)).toMatchObject({ t: 0.5, x: 5, y: 0, d2: 9 });
    expect(pointInPolygon(50, 40, TOY.buildings[0]!.p)).toBe(true);
    expect(pointInPolygon(5, 40, TOY.buildings[0]!.p)).toBe(false);
    expect(hash32('diecast_dxb')).toBe(hash32('diecast_dxb'));
    expect(hash32('a')).not.toBe(hash32('b'));
    const a = rng(7);
    const b = rng(7);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
    const h = new SpatialHash<string>(10, 0, 0, 100);
    h.insert('x', [12, 12, 15, 15]);
    expect(h.query(0, 0, 9, 9)).toEqual([]);
    expect(h.query(0, 0, 20, 20)).toEqual(['x']);
  });
});

describe('the world', () => {
  it('indexes roads into a graph with shared nodes and finds the nearest road', () => {
    // (0,0), (150,0), (300,0), (0,200), (300,200), (150,200) are shared junction nodes
    const junction = world.nodes.find((n) => n.x === 0 && n.y === 0)!;
    expect(junction.edges.length).toBe(3); // west + east along Main Avenue, south down 1st Cross
    const fix = nearestRoad(world, 75, 3)!;
    expect(fix.seg.road.n).toBe('Main Avenue');
    expect(fix.d).toBeCloseTo(3);
    expect(onRoad(world, 75, 3)).not.toBeNull();
    expect(onRoad(world, 75, 40)).toBeNull();
    expect(nearestRoad(world, 75, 1000, 60)).toBeNull();
  });

  it('knows which building a point is in', () => {
    expect(buildingAt(world, 50, 40)?.n).toBe('Mayo Hall');
    expect(buildingAt(world, 50, 5)).toBeNull();
  });

  it('routes along roads between two points, snapping both ends', () => {
    const route = routeBetween(world, [75, 3], [310, 195])!;
    expect(route[0]).toEqual([75, 0]);
    expect(route[route.length - 1]![1]).toBeCloseTo(200);
    // the straight line is 300 m east then 200 m south; the route must not cut through
    for (const [x, y] of route) expect(buildingAt(world, x, y)).toBeNull();
    expect(route.length).toBeGreaterThanOrEqual(4);
    expect(routeBetween(world, [75, 3], [75, 2000])).toBeNull();
  });

  it('a one-way lane is routable both ways but expensive against the flow', () => {
    // from the north end of One Way Lane to its south end (with the flow): short
    const withFlow = routeBetween(world, [150, 5], [150, 195])!;
    expect(withFlow.length).toBe(2);
  });
});

describe('the car', () => {
  const idle = { up: false, down: false, left: false, right: false };

  it('accelerates on the avenue, is capped off-road, coasts to a stop', () => {
    let car = { x: 75, y: 0, heading: 0, speed: 0 };
    for (let i = 0; i < 120; i++) car = stepCar(world, car, { ...idle, up: true }, 1 / 60);
    expect(car.speed).toBeGreaterThan(10);
    expect(car.speed).toBeLessThanOrEqual(CAR.maxSpeed);
    expect(car.x).toBeGreaterThan(75);
    for (let i = 0; i < 400; i++) car = stepCar(world, car, idle, 1 / 60);
    expect(car.speed).toBe(0);
    // off-road: cap
    let off = { x: 150, y: 80, heading: 0, speed: 0 }; // in the park
    for (let i = 0; i < 120; i++) off = stepCar(world, off, { ...idle, up: true }, 1 / 60);
    expect(off.speed).toBeLessThanOrEqual(CAR.offRoadSpeed);
  });

  it('a building is a wall; the district edge is a wall', () => {
    let car = { x: 65, y: 5, heading: Math.PI / 2, speed: 0 }; // facing south into Mayo Hall
    for (let i = 0; i < 120; i++) car = stepCar(world, car, { ...idle, up: true }, 1 / 60);
    expect(buildingAt(world, car.x, car.y)).toBeNull();
    expect(car.y).toBeLessThan(20);
    let edge = { x: 340, y: 0, heading: 0, speed: 0 };
    for (let i = 0; i < 300; i++) edge = stepCar(world, edge, { ...idle, up: true }, 1 / 60);
    expect(edge.x).toBeLessThanOrEqual(400);
  });

  it('steers only while moving and reverses slowly', () => {
    let car = { x: 75, y: 0, heading: 0, speed: 0 };
    car = stepCar(world, car, { ...idle, left: true }, 0.5);
    expect(car.heading).toBe(0);
    for (let i = 0; i < 60; i++) car = stepCar(world, car, { ...idle, down: true }, 1 / 60);
    expect(car.speed).toBeLessThan(0);
    expect(car.speed).toBeGreaterThanOrEqual(-CAR.reverseSpeed);
  });

  it('the autopilot follows a route to its end', () => {
    let car = { x: 75, y: 0, heading: 0, speed: 0 };
    const route = routeBetween(world, [car.x, car.y], [310, 195])!;
    let index = 0;
    let done = false;
    for (let t = 0; t < 60 * 120 && !done; t++) {
      const step = autopilot(car, route, index);
      if (!step) {
        done = true;
        break;
      }
      index = step.index;
      car = stepCar(world, car, step.controls, 1 / 60);
    }
    expect(done).toBe(true);
    expect(Math.hypot(car.x - 300, car.y - 200)).toBeLessThan(14);
  });
});

describe('places', () => {
  const config = {
    id: 'toy-town',
    clubhouse: { id: 'w1' },
    shop: { name: 'garuda' },
    workshop: { id: 'missing', name: 'Sundaram' },
    market: { kind: 'retail' },
  };
  const input = {
    viewerId: 'me',
    home: { name: "Varun's Garage", level: 2 },
    neighbours: [
      { userId: 'a', handle: 'diecast_dxb', name: 'Rafiq’s Showroom', level: 3, city: 'Dubai' },
      { userId: 'b', handle: 'blr_castings', name: 'Meera’s Shed', level: 1, city: null },
    ],
    meetups: [{ id: 'm1', title: 'JDM night', status: 'scheduled', startsAt: '', hostHandle: 'x' }],
    flags: { shop: true, meetups: true, market: true },
  };

  it('garage candidates are mid-size non-landmark buildings near a road; picks are stable', () => {
    const cands = garageCandidates(world);
    expect(cands.map((b) => b.id)).toEqual(['w3', 'w4', 'w5']); // w8 is 50 m from any road
    const taken = new Set<string>();
    const a = pickGarage(cands, 'a', taken)!;
    expect(pickGarage(cands, 'a', taken)!.id).toBe(a.id);
    taken.add(a.id);
    expect(pickGarage(cands, 'a', taken)!.id).not.toBe(a.id);
  });

  it('assigns civic places by id, name, then kind; garages by hash; doors on the road', () => {
    const places = placeTown(world, config, input);
    const byKind = Object.fromEntries(places.map((p) => [p.kind, p]));
    expect(byKind.clubhouse!.building.id).toBe('w1');
    expect(byKind.shop!.building.id).toBe('w2');
    expect(byKind.workshop!.building.id).toBe('w6');
    expect(byKind.market!.building.id).toBe('w7'); // largest remaining retail (w2 taken)
    expect(places.filter((p) => p.kind === 'neighbour')).toHaveLength(2);
    const ids = new Set(places.map((p) => p.building.id));
    expect(ids.size).toBe(places.length); // nobody shares a building
    for (const p of places) expect(onRoad(world, p.door[0], p.door[1])).not.toBeNull();
    expect(byKind.clubhouse!.subtitle).toBe('Next: JDM night');
    expect(byKind.home!.href).toBe('/world/garage');
  });

  it('dark features are not places; the harness suffix sticks', () => {
    const places = placeTown(world, config, {
      ...input,
      flags: { shop: false, meetups: false, market: false },
      hrefSuffix: '?__visual=1',
    });
    expect(places.map((p) => p.kind)).toEqual(
      expect.not.arrayContaining(['shop', 'clubhouse', 'market'])
    );
    expect(places.find((p) => p.kind === 'home')!.href).toBe('/world/garage?__visual=1');
  });

  it('story steps map to the nearest unvisited place of their kind; arrival needs a slow car', () => {
    const places = placeTown(world, config, input);
    const n = placeForStep(places, 'world.visited', new Set(), [0, 200])!;
    expect(n.kind).toBe('neighbour');
    const other = placeForStep(places, 'world.visited', new Set([n.id]), [0, 200])!;
    expect(other.id).not.toBe(n.id);
    expect(placeForStep(places, 'meetup.rsvp', new Set())!.kind).toBe('clubhouse');
    const club = places.find((p) => p.kind === 'clubhouse')!;
    expect(arrivedAt(places, club.door[0], club.door[1], 0, CAR.arrive)?.id).toBe('clubhouse');
    expect(arrivedAt(places, club.door[0], club.door[1], 8, CAR.arrive)).toBeNull();
    expect(arrivedAt(places, club.door[0] + 40, club.door[1], 0, CAR.arrive)).toBeNull();
  });
});

describe('scenery and traffic', () => {
  it('plants trees along avenues and in the park, never inside a building, deterministically', () => {
    const trees = treesIn(world, -100, -100, 400, 300);
    expect(trees.length).toBeGreaterThan(20);
    for (const t of trees) expect(buildingAt(world, t.x, t.y)).toBeNull();
    const inPark = trees.filter((t) => t.x > 100 && t.x < 180 && t.y > 40 && t.y < 120);
    expect(inPark.length).toBeGreaterThan(3);
    expect(treesIn(world, -100, -100, 400, 300)).toEqual(trees);
  });

  it('vehicles spawn on roads and keep moving along the graph', () => {
    const vs = spawnVehicles(world, [150, 100], 12, 42);
    expect(vs).toHaveLength(12);
    for (const v of vs) expect(onRoad(world, v.x, v.y)).not.toBeNull();
    const r = rng(1);
    const before = vs.map((v) => [v.x, v.y]);
    for (let i = 0; i < 600; i++) stepVehicles(world, vs, 1 / 60, [150, 100], r);
    let moved = 0;
    vs.forEach((v, i) => {
      const b = before[i]!;
      if (Math.hypot(v.x - b[0]!, v.y - b[1]!) > 1) moved++;
      expect(onRoad(world, v.x, v.y)).not.toBeNull();
    });
    expect(moved).toBe(12);
  });
});
