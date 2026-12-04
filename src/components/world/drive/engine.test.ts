import { describe, it, expect } from 'vitest';
import {
  CAR,
  arrivedAt,
  autopilot,
  centre,
  findPath,
  parseTown,
  placeForStep,
  placeKindForEvent,
  placeTown,
  spawn,
  stepCar,
  targetForTap,
  type TownInput,
} from './engine';

const map = parseTown();

const input: TownInput = {
  home: { name: "Varun's Garage", level: 2 },
  neighbours: [
    { userId: 'a', handle: 'diecast_dxb', name: 'Rafiq’s Showroom', level: 3, city: 'Dubai' },
    { userId: 'b', handle: 'blr_castings', name: 'Meera’s Shed', level: 1, city: null },
  ],
  meetups: [
    {
      id: 'm1',
      title: 'JDM night',
      status: 'scheduled',
      startsAt: '2026-12-10T18:00:00Z',
      hostHandle: 'diecast_dxb',
    },
  ],
  flags: { shop: true, meetups: true, market: true },
};

describe('the town', () => {
  it('parses: every plot has a door on a road and every door reaches every other door', () => {
    expect(map.width).toBe(19);
    expect(map.height).toBe(7);
    expect(map.plots.length).toBeGreaterThanOrEqual(12);
    for (const p of map.plots) expect(map.tiles[p.door.y]![p.door.x]).toBe('road');
    // no two plots share a door, or arrival could not tell them apart
    const doors = map.plots.map((p) => `${p.door.x},${p.door.y}`);
    expect(new Set(doors).size).toBe(doors.length);
    const first = map.plots[0]!.door;
    for (const p of map.plots) expect(findPath(map, first, p.door)).not.toBeNull();
  });

  it('has exactly one of each named plot and several neighbour plots', () => {
    const count = (slot: string) => map.plots.filter((p) => p.slot === slot).length;
    expect(count('home')).toBe(1);
    expect(count('clubhouse')).toBe(1);
    expect(count('shop')).toBe(1);
    expect(count('workshop')).toBe(1);
    expect(count('market')).toBe(1);
    expect(count('neighbour')).toBeGreaterThanOrEqual(7);
  });

  it('refuses a map whose plot faces no road', () => {
    expect(() => parseTown(['G..', '...'])).toThrow(/faces no road/);
  });

  it('findPath is inclusive, 4-connected and null off-road', () => {
    const path = findPath(map, { x: 0, y: 1 }, { x: 0, y: 5 })!;
    expect(path[0]).toEqual({ x: 0, y: 1 });
    expect(path[path.length - 1]).toEqual({ x: 0, y: 5 });
    expect(path).toHaveLength(5);
    expect(findPath(map, { x: 1, y: 0 }, { x: 0, y: 1 })).toBeNull();
  });
});

describe('places', () => {
  const places = placeTown(map, input);

  it('fills home, neighbours in order, clubhouse, shop, workshop, market', () => {
    expect(places.map((p) => p.kind)).toEqual(
      expect.arrayContaining(['home', 'neighbour', 'clubhouse', 'shop', 'workshop', 'market'])
    );
    const neighbours = places.filter((p) => p.kind === 'neighbour');
    expect(neighbours.map((p) => p.handle)).toEqual(['diecast_dxb', 'blr_castings']);
    expect(neighbours[0]!.href).toBe('/world/g/diecast_dxb');
    expect(places.find((p) => p.kind === 'home')).toMatchObject({
      label: "Varun's Garage",
      level: 2,
      href: '/world/garage',
    });
  });

  it('a dark feature is not a place (D-028) and the harness suffix sticks to every link', () => {
    const dark = placeTown(map, {
      ...input,
      flags: { shop: false, meetups: false, market: false },
      hrefSuffix: '?__visual=1',
    });
    expect(dark.map((p) => p.kind)).toEqual(
      expect.not.arrayContaining(['shop', 'clubhouse', 'market'])
    );
    expect(dark.find((p) => p.kind === 'home')!.href).toBe('/world/garage?__visual=1');
  });

  it('the clubhouse says what is on: live beats scheduled beats nothing', () => {
    const club = (meetups: TownInput['meetups']) =>
      placeTown(map, { ...input, meetups }).find((p) => p.kind === 'clubhouse')!;
    expect(club([])).toMatchObject({
      subtitle: 'No meetups coming up',
      href: '/world/meetups',
      live: false,
    });
    expect(club(input.meetups)).toMatchObject({
      subtitle: 'Next: JDM night',
      href: '/world/meetups/m1',
      action: 'See the meetup',
    });
    expect(
      club([
        ...input.meetups,
        { id: 'm2', title: 'Club night', status: 'live', startsAt: '', hostHandle: 'x' },
      ])
    ).toMatchObject({
      subtitle: 'Club night · live now',
      href: '/world/meetups/m2',
      action: 'Join the room',
      live: true,
    });
  });

  it('story events map to places; neighbour steps rotate through unvisited garages', () => {
    expect(placeKindForEvent('item.created')).toBe('workshop');
    expect(placeKindForEvent('world.visited')).toBe('neighbour');
    expect(placeKindForEvent('meetup.rsvp')).toBe('clubhouse');
    expect(placeKindForEvent('world.level_up')).toBe('shop');
    expect(placeKindForEvent('world.garage_created')).toBe('home');
    expect(placeKindForEvent('quest.completed')).toBe('home');
    expect(placeForStep(places, 'world.visited')!.handle).toBe('diecast_dxb');
    expect(placeForStep(places, 'world.visited', new Set(['g:a']))!.handle).toBe('blr_castings');
    expect(placeForStep(places, 'world.visited', new Set(['g:a', 'g:b']))!.handle).toBe(
      'diecast_dxb'
    );
    expect(placeForStep([], 'world.visited')).toBeNull();
  });
});

describe('the car', () => {
  const places = placeTown(map, input);
  const idle = { up: false, down: false, left: false, right: false };

  it('spawns at the home door, facing east, stopped', () => {
    const car = spawn(places, map);
    const home = places.find((p) => p.kind === 'home')!;
    expect(car).toEqual({ ...centre(home.plot.door), heading: 0, speed: 0 });
  });

  it('accelerates along the avenue, coasts to a stop, never leaves the road', () => {
    let car = spawn(places, map);
    for (let i = 0; i < 30; i++) car = stepCar(map, car, { ...idle, up: true }, 1 / 60);
    expect(car.speed).toBeGreaterThan(0);
    expect(car.speed).toBeLessThanOrEqual(CAR.maxSpeed);
    expect(car.x).toBeGreaterThan(spawn(places, map).x);
    for (let i = 0; i < 120; i++) car = stepCar(map, car, idle, 1 / 60);
    expect(car.speed).toBe(0);
    expect(map.tiles[Math.floor(car.y)]![Math.floor(car.x)]).toBe('road');
  });

  it('a wall of grass stops the car (no driving through plots)', () => {
    // facing south from the top avenue at a column with no cross street
    let car = { x: 1.5, y: 1.5, heading: Math.PI / 2, speed: 0 };
    for (let i = 0; i < 90; i++) car = stepCar(map, car, { ...idle, up: true }, 1 / 60);
    expect(Math.floor(car.y)).toBe(1);
    // pinned: whatever the throttle adds in a frame, the wall takes back
    expect(car.speed).toBeLessThan(CAR.accel / 60 + 1e-9);
  });

  it('reverses, steers only while moving', () => {
    let car = spawn(places, map);
    car = stepCar(map, car, { ...idle, left: true }, 0.5);
    expect(car.heading).toBe(0);
    for (let i = 0; i < 30; i++) car = stepCar(map, car, { ...idle, down: true }, 1 / 60);
    expect(car.speed).toBeLessThan(0);
    expect(car.speed).toBeGreaterThanOrEqual(-CAR.reverseSpeed);
  });

  it('arrives when stopped at a door, not while driving past', () => {
    const club = places.find((p) => p.kind === 'clubhouse')!;
    const at = { ...centre(club.plot.door), heading: 0, speed: 0 };
    expect(arrivedAt(places, at)?.id).toBe('clubhouse');
    expect(arrivedAt(places, { ...at, speed: 2 })).toBeNull();
    expect(arrivedAt(places, { ...at, x: at.x - 1 })).toBeNull(); // (9,1): nobody's door
  });

  it('autopilot follows a path to the door and reports done', () => {
    const club = places.find((p) => p.kind === 'clubhouse')!;
    let car = spawn(places, map);
    const path = findPath(map, { x: Math.floor(car.x), y: Math.floor(car.y) }, club.plot.door)!;
    let index = 0;
    let done = false;
    for (let t = 0; t < 60 * 40 && !done; t++) {
      const step = autopilot(car, path, index);
      if (!step) {
        done = true;
        break;
      }
      index = step.index;
      car = stepCar(map, car, step.controls, 1 / 60);
    }
    expect(done).toBe(true);
    // let it settle, then it counts as arrived
    for (let i = 0; i < 120; i++) car = stepCar(map, car, idle, 1 / 60);
    expect(arrivedAt(places, car)?.id).toBe('clubhouse');
  });

  it('a tap resolves a plot or its door to the place, a road tile to itself, grass to nothing', () => {
    const shop = places.find((p) => p.kind === 'shop')!;
    expect(targetForTap(map, places, shop.plot.x, shop.plot.y)!.place?.id).toBe('shop');
    expect(targetForTap(map, places, shop.plot.door.x, shop.plot.door.y)!.place?.id).toBe('shop');
    expect(targetForTap(map, places, 1, 1)).toEqual({ place: null, tile: { x: 1, y: 1 } });
    expect(targetForTap(map, places, 1, 3)).toBeNull();
  });
});
