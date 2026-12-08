// The harness's other collector (W16-08, pure): a car that spawns up the road from the viewer's
// garage, facing it, and then drives the story's places in a loop with the same autopilot the
// tap-to-drive uses — so the drive map can be checked (and Playwright can assert) without a
// second signed-in browser on the presence channel.
import { dist } from './geom';
import type { Place } from './places';
import type { Point } from './types';
import { autopilot, routeBetween, stepCar, type Car, type World } from './world';

export interface Ghost {
  car: Car;
  path: Point[] | null;
  index: number;
  /** Which stop is next (home first, so the ghost passes the viewer). */
  next: number;
}

/** Spawn `back` metres before the viewer's position along the road from the nearest far place,
 *  facing the viewer. Falls back to that place's door. */
export function spawnGhost(world: World, places: Place[], at: Point, back = 140): Ghost {
  const far =
    places.find((p) => p.kind !== 'home' && dist(p.door[0], p.door[1], at[0], at[1]) > back + 10) ??
    places.find((p) => p.kind !== 'home') ??
    null;
  let start: Point = far?.door ?? at;
  let heading = 0;
  const path = far ? routeBetween(world, far.door, at) : null;
  if (path && path.length > 1) {
    let left = back;
    start = path[path.length - 1]!;
    for (let i = path.length - 1; i > 0 && left > 0; i--) {
      const a = path[i]!;
      const b = path[i - 1]!;
      const l = dist(a[0], a[1], b[0], b[1]);
      if (l < 1e-6) continue;
      heading = Math.atan2(a[1] - b[1], a[0] - b[0]);
      if (l >= left) {
        const t = left / l;
        start = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        left = 0;
      } else {
        left -= l;
        start = b;
      }
    }
  }
  return { car: { x: start[0], y: start[1], heading, speed: 0 }, path: null, index: 0, next: 0 };
}

/** One frame of the ghost's drive: plan the next stop when the last is reached, then follow. */
export function stepGhost(world: World, ghost: Ghost, places: Place[], dt: number): void {
  if (!ghost.path) {
    const home = places.find((p) => p.kind === 'home');
    const stops = [...(home ? [home] : []), ...places.filter((p) => p !== home)];
    if (!stops.length) return;
    const stop = stops[ghost.next % stops.length]!;
    ghost.next++;
    ghost.path = routeBetween(world, [ghost.car.x, ghost.car.y], stop.door);
    ghost.index = 0;
    if (!ghost.path) return; // off the network: try the next stop next frame
  }
  const step = autopilot(ghost.car, ghost.path, ghost.index);
  if (!step) {
    ghost.path = null;
    return;
  }
  ghost.index = step.index;
  ghost.car = stepCar(world, ghost.car, step.controls, dt);
}
