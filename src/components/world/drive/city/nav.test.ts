import { describe, expect, it } from 'vitest';
import {
  OFF_ROUTE_M,
  bearingFrom,
  buildNotables,
  formatDistance,
  isNotable,
  nearbyOf,
  planRoute,
  progressOn,
  remainingPath,
  replan,
  turnDirection,
  type NavRoute,
} from './nav';
import { placeTown } from './places';
import { parseDistrict, type District } from './types';
import { buildWorld, type Car } from './world';

/** Two avenues (y = 0, y = 200) joined by cross streets at x = 0 and x = 300; landmarks along the
 *  north avenue, houses along the south one, a named park. Metres, y south. */
const TOY: District = parseDistrict({
  id: 'toy-nav',
  name: 'Toy Nav',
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
      w: 7,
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
      w: 7,
      p: [
        [300, 0],
        [300, 200],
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
      n: 'Shree Nilaya',
      k: 'house',
      h: 7,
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
      p: [
        [200, 150],
        [220, 150],
        [220, 175],
        [200, 175],
      ],
    },
    {
      id: 'w7',
      n: 'Trinity Church',
      k: 'worship',
      h: 18,
      p: [
        [320, 80],
        [350, 80],
        [350, 110],
        [320, 110],
      ],
    },
  ],
  areas: [
    {
      id: 'a1',
      k: 'park',
      n: 'Cubbon Park',
      p: [
        [-40, 40],
        [-10, 40],
        [-10, 160],
        [-40, 160],
      ],
    },
  ],
  pois: [{ id: 9, k: 'station', n: 'Trinity Metro', x: 330, y: 190 }],
});

const world = buildWorld(TOY);
const places = placeTown(
  world,
  {
    id: 'toy-nav',
    clubhouse: { id: 'w1' },
    shop: { id: 'w2' },
    workshop: { id: 'w6' },
    market: { name: 'nothing here' },
  },
  {
    viewerId: 'me',
    home: { name: 'My garage', level: 2 },
    neighbours: [{ userId: 'u2', handle: 'varun', name: "Varun's garage", level: 3, city: null }],
    meetups: [],
    flags: { shop: true, meetups: true, market: true },
  }
);
const notables = buildNotables(world, places);
const car = (x: number, y: number, heading = 0, speed = 0): Car => ({ x, y, heading, speed });

describe('turn directions', () => {
  it('reads a clockwise heading change as a right turn (x east, y south)', () => {
    expect(turnDirection(0, Math.PI / 2)).toBe('right');
    expect(turnDirection(0, -Math.PI / 2)).toBe('left');
    expect(turnDirection(0, 0.1)).toBe('straight');
    expect(turnDirection(0, 0.6)).toBe('slight-right');
    expect(turnDirection(0, Math.PI - 0.1)).toBe('uturn');
    expect(turnDirection(Math.PI - 0.2, -Math.PI + 0.2)).toBe('straight'); // wraps
  });
});

describe('planRoute', () => {
  const route = planRoute(world, [-40, 0], [300, 150], '2nd Cross garage', 'g:x', notables.all)!;

  it('follows Main Avenue then turns right into 2nd Cross', () => {
    expect(route).not.toBeNull();
    expect(route.legs.map((l) => l.road)).toEqual(['Main Avenue', '2nd Cross']);
    expect(route.turns).toHaveLength(1);
    expect(route.turns[0]!.dir).toBe('right');
    expect(route.turns[0]!.road).toBe('2nd Cross');
    expect(route.turns[0]!.at).toBeCloseTo(340, 0);
    expect(route.total).toBeCloseTo(490, 0);
  });

  it('lists the notables along the way in route order with the driver side', () => {
    const labels = route.waypoints.map((w) => `${w.label}|${w.side}`);
    // both landmarks sit south of the eastbound avenue = on the driver's right
    expect(labels).toContain('Clubhouse · Mayo Hall|right');
    expect(labels).toContain('World shop · Garuda Mall|right');
    // the church sits east of the southbound cross street = on the driver's left
    expect(labels).toContain('Trinity Church|left');
    const ats = route.waypoints.map((w) => w.at);
    expect([...ats].sort((a, b) => a - b)).toEqual(ats);
    // nothing 70 m+ away from the line
    expect(labels.some((l) => l.startsWith('Cubbon Park'))).toBe(false);
  });

  it('returns null when a point is nowhere near a road', () => {
    expect(planRoute(world, [-95, -95], [300, 150], 'x', null)).toBeNull();
  });
});

describe('progressOn', () => {
  const route = planRoute(world, [-40, 0], [300, 150], 'dest', null, notables.all)!;

  it('measures along, remaining and the next turn from a car on the route', () => {
    const p = progressOn(route, car(100, 0));
    expect(p.offBy).toBeCloseTo(0, 5);
    expect(p.offRoute).toBe(false);
    expect(p.along).toBeCloseTo(140, 0);
    expect(p.remaining).toBeCloseTo(350, 0);
    expect(p.nextTurn?.dir).toBe('right');
    expect(p.nextTurn?.inM).toBeCloseTo(200, 0);
    expect(p.road).toBe('Main Avenue');
  });

  it('flags a detour and reports how far off the line the car is', () => {
    const p = progressOn(route, car(100, 60));
    expect(p.offBy).toBeCloseTo(60, 5);
    expect(p.offRoute).toBe(true);
    expect(OFF_ROUTE_M).toBeLessThan(60);
  });

  it('has no next turn once past the junction', () => {
    const p = progressOn(route, car(300, 120, Math.PI / 2));
    expect(p.nextTurn).toBeNull();
    expect(p.road).toBe('2nd Cross');
    expect(p.remaining).toBeCloseTo(30, 0);
  });

  it('keeps progress near the last segment when the route doubles back past the car', () => {
    // a U: out along y = 0, back along y = 30; the car sits between the two legs
    const u: NavRoute = {
      path: [
        [0, 0],
        [100, 0],
        [100, 30],
        [0, 30],
      ],
      cum: [0, 100, 130, 230],
      total: 230,
      legs: [],
      turns: [],
      waypoints: [],
      dest: [0, 30],
      destLabel: 'u',
      placeId: null,
    };
    const c = car(50, 12);
    expect(progressOn(u, c).segment).toBe(0); // nearest leg wins with no history
    expect(progressOn(u, c, 2).segment).toBe(2); // on the way back: stays on the way back
    expect(progressOn(u, c, 2).along).toBeCloseTo(180, 5);
    expect(progressOn(u, c, 0).segment).toBe(0);
    // far from the hinted window: falls back to the nearest leg anywhere
    expect(progressOn(u, car(50, 200), 2).offRoute).toBe(true);
  });

  it('draws only what is ahead, from the car projection', () => {
    const p = progressOn(route, car(100, 3));
    const ahead = remainingPath(route, p, car(100, 3));
    expect(ahead[0]).toEqual([100, 0]);
    expect(ahead[ahead.length - 1]).toEqual(route.path[route.path.length - 1]);
    expect(ahead.length).toBe(route.path.length - p.segment);
  });
});

describe('replan', () => {
  const route = planRoute(world, [-40, 0], [300, 150], 'dest', null, notables.all)!;

  it('re-routes from a detour on another road (left turn from South Avenue)', () => {
    const next = replan(world, route, car(100, 200), notables.all)!;
    expect(next).not.toBeNull();
    expect(next.legs[0]!.road).toBe('South Avenue');
    expect(next.turns[0]!.dir).toBe('left');
    expect(next.dest).toEqual(route.dest);
    expect(next.destLabel).toBe('dest');
  });

  it('keeps the old route while the car is off the road network', () => {
    expect(replan(world, route, car(100, 100), notables.all)).toBeNull();
  });
});

describe('notables and nearby', () => {
  it('keeps landmarks, named civic buildings, parks and stations; drops nameless houses', () => {
    const labels = notables.all.map((n) => n.label);
    expect(labels).toContain('Trinity Church');
    expect(labels).toContain('Cubbon Park');
    expect(labels).toContain('Trinity Metro');
    expect(labels).toContain("Varun's garage");
    expect(labels).toContain('Clubhouse · Mayo Hall'); // the place's name wins over the OSM one
    expect(labels).not.toContain('Mayo Hall');
    expect(labels.filter((l) => l === '')).toHaveLength(0);
    expect(isNotable(TOY.buildings[2]!)).toBe(false);
    expect(isNotable(TOY.buildings[3]!)).toBe(false); // a named house is not a landmark
  });

  it('says where things are from the driver seat', () => {
    const c = car(0, 0, 0);
    expect(bearingFrom(c, 100, 2)).toBe('ahead');
    expect(bearingFrom(c, 10, 100)).toBe('right');
    expect(bearingFrom(c, 10, -100)).toBe('left');
    expect(bearingFrom(c, -100, 0)).toBe('behind');
  });

  it('lists the nearest notables with distance and bearing, places first', () => {
    const items = nearbyOf(notables, car(0, 0, 0), 450, 5);
    expect(items.length).toBeGreaterThan(0);
    expect(items.length).toBeLessThanOrEqual(5);
    const mayo = items.find((i) => i.notable.label === 'Clubhouse · Mayo Hall')!;
    expect(mayo.distance).toBeCloseTo(Math.hypot(65, 40), 1);
    expect(mayo.bearing).toBe('right');
    for (let i = 1; i < items.length; i++)
      expect(
        items[i]!.distance * (items[i]!.notable.kind === 'place' ? 0.6 : 1)
      ).toBeGreaterThanOrEqual(
        items[i - 1]!.distance * (items[i - 1]!.notable.kind === 'place' ? 0.6 : 1) - 1e-9
      );
  });

  it('skips the place the car is at', () => {
    const items = nearbyOf(notables, car(65, 0), 450, 9, 'clubhouse');
    expect(items.some((i) => i.notable.placeId === 'clubhouse')).toBe(false);
  });
});

describe('formatDistance', () => {
  it('rounds metres to 5 and kilometres to a decimal', () => {
    expect(formatDistance(83)).toBe('85 m');
    expect(formatDistance(2)).toBe('5 m');
    expect(formatDistance(1234)).toBe('1.2 km');
    expect(formatDistance(12_340)).toBe('12 km');
  });
});
