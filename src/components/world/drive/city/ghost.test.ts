import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { districtMeta } from './districts';
import { dist } from './geom';
import { spawnGhost, stepGhost } from './ghost';
import { placeTown } from './places';
import { parseDistrict } from './types';
import { buildWorld } from './world';

// the real district, as the page fetches it
const district = parseDistrict(
  JSON.parse(readFileSync('public/world/districts/blr-mgroad.json', 'utf8'))
);
const world = buildWorld(district);
const meta = districtMeta('blr-mgroad');
const places = placeTown(world, meta.places, {
  viewerId: 'me',
  home: { name: 'My garage', level: 2 },
  neighbours: [
    { userId: 'u2', handle: 'diecast_dxb', name: "Rafiq's Showroom", level: 3, city: null },
  ],
  meetups: [],
  flags: { shop: true, meetups: true, market: true },
});
const home = places.find((p) => p.kind === 'home')!;

describe('the harness ghost on MG Road', () => {
  it('spawns up the road from the garage and drives past it within a minute', () => {
    const ghost = spawnGhost(world, places, home.door);
    const start = { ...ghost.car };
    const d0 = dist(start.x, start.y, home.door[0], home.door[1]);
    expect(d0).toBeGreaterThan(100);
    expect(d0).toBeLessThan(160);
    let closest = d0;
    let travelled = 0;
    let prev = ghost.car;
    for (let t = 0; t < 60; t += 1 / 60) {
      stepGhost(world, ghost, places, 1 / 60);
      travelled += dist(prev.x, prev.y, ghost.car.x, ghost.car.y);
      prev = ghost.car;
      closest = Math.min(closest, dist(ghost.car.x, ghost.car.y, home.door[0], home.door[1]));
    }
    expect(travelled).toBeGreaterThan(100);
    expect(closest).toBeLessThan(15);
    // and keeps going: the next stop is planned once home is reached
    expect(ghost.next).toBeGreaterThanOrEqual(2);
  });
});
