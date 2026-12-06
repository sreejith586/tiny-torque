// The chase camera and the moving things (MV-W15, pure except for the buffer it fills).
import type { Vehicle } from '../city/traffic';
import { CAR, type Car } from '../city/world';
import type { Palette3D } from './city3d';
import { mat4LookAt, mat4Multiply, mat4Perspective, type Mat4, type Vec3 } from './mat';
import type { Point } from '../city/types';
import { box, disc, orientedBox, ribbon, type MeshBuffer } from './mesh';

export interface ChaseCamera {
  eye: Vec3;
  target: Vec3;
}

/** Where the camera wants to be: behind and above the car, looking a little ahead. Speed pulls
 *  it back and up so fast driving reads as fast. */
export function chaseGoal(car: Car): ChaseCamera {
  const fx = Math.cos(car.heading);
  const fz = Math.sin(car.heading);
  const back = 11 + Math.min(6, Math.abs(car.speed) * 0.25);
  const up = 4.6 + Math.min(2.5, Math.abs(car.speed) * 0.1);
  return {
    eye: [car.x - fx * back, up, car.y - fz * back],
    target: [car.x + fx * 9, 1.4, car.y + fz * 9],
  };
}

/** Exponential smoothing towards the goal (frame-rate independent). */
export function smoothCamera(
  cur: ChaseCamera,
  goal: ChaseCamera,
  dt: number,
  rate = 6
): ChaseCamera {
  const k = 1 - Math.exp(-rate * dt);
  const mix = (a: Vec3, b: Vec3): Vec3 => [
    a[0] + (b[0] - a[0]) * k,
    a[1] + (b[1] - a[1]) * k,
    a[2] + (b[2] - a[2]) * k,
  ];
  return { eye: mix(cur.eye, goal.eye), target: mix(cur.target, goal.target) };
}

export function viewProjection(cam: ChaseCamera, aspect: number, fovDeg = 62): Mat4 {
  const proj = mat4Perspective((fovDeg * Math.PI) / 180, aspect, 0.8, 1400);
  const view = mat4LookAt(cam.eye, cam.target, [0, 1, 0]);
  return mat4Multiply(proj, view);
}

export function forwardOf(cam: ChaseCamera): Vec3 {
  const dx = cam.target[0] - cam.eye[0];
  const dz = cam.target[2] - cam.eye[2];
  const l = Math.hypot(dx, dz) || 1;
  return [dx / l, 0, dz / l];
}

/** The player's car: body, cabin, four wheels, headlights (emissive), tail lights. */
export function carMesh(buf: MeshBuffer, car: Car, p: Palette3D): void {
  const { x, y: z, heading } = car;
  const c = Math.cos(heading);
  const s = Math.sin(heading);
  const dark: Vec3 = [p.playerCar[0] * 0.75, p.playerCar[1] * 0.75, p.playerCar[2] * 0.75];
  orientedBox(buf, x, z, heading, CAR.halfL, CAR.halfW, 0.35, 0.75, p.playerCar, p.playerCar);
  orientedBox(buf, x - c * 0.35, z - s * 0.35, heading, 0.95, 0.8, 1.1, 0.7, dark, p.playerCabin);
  const wheel: Vec3 = [0.08, 0.08, 0.08];
  for (const [dl, dw] of [
    [1.3, 0.95],
    [1.3, -0.95],
    [-1.3, 0.95],
    [-1.3, -0.95],
  ]) {
    orientedBox(
      buf,
      x + c * dl! - s * dw!,
      z + s * dl! + c * dw!,
      heading,
      0.35,
      0.12,
      0,
      0.6,
      wheel,
      wheel
    );
  }
  const hl: Vec3 = p.window;
  for (const dw of [0.6, -0.6]) {
    orientedBox(
      buf,
      x + c * (CAR.halfL + 0.02) - s * dw,
      z + s * (CAR.halfL + 0.02) + c * dw,
      heading,
      0.05,
      0.18,
      0.6,
      0.25,
      hl,
      hl,
      1
    );
    orientedBox(
      buf,
      x - c * (CAR.halfL + 0.02) - s * dw,
      z - s * (CAR.halfL + 0.02) + c * dw,
      heading,
      0.05,
      0.18,
      0.6,
      0.25,
      [0.9, 0.15, 0.1],
      [0.9, 0.15, 0.1],
      1
    );
  }
}

export function vehicleMesh(buf: MeshBuffer, v: Vehicle, p: Palette3D): void {
  if (v.kind === 'bus') {
    orientedBox(buf, v.x, v.y, v.heading, 5.8, 1.25, 0.4, 2.0, p.bmtcBlue, p.bmtcBlue);
    orientedBox(buf, v.x, v.y, v.heading, 5.8, 1.26, 2.4, 0.9, p.busWhite, p.busWhite);
  } else if (v.kind === 'auto') {
    const body = v.v % 3 === 0 ? p.autoGreen : p.autoBlack;
    orientedBox(buf, v.x, v.y, v.heading, 1.3, 0.65, 0.3, 0.7, body, body);
    orientedBox(buf, v.x, v.y, v.heading, 1.1, 0.66, 1.0, 0.7, p.autoYellow, p.autoYellow);
  } else {
    const colour = p.carColours[v.v % p.carColours.length]!;
    orientedBox(buf, v.x, v.y, v.heading, 2.1, 0.9, 0.35, 0.7, colour, colour);
    orientedBox(
      buf,
      v.x - Math.cos(v.heading) * 0.3,
      v.y - Math.sin(v.heading) * 0.3,
      v.heading,
      0.9,
      0.78,
      1.05,
      0.6,
      [colour[0] * 0.6, colour[1] * 0.6, colour[2] * 0.6],
      p.playerCabin
    );
  }
}

/** A marker over a place's door: a slim floating post with a glowing cap, slowly bobbing. */
export function markerMesh(
  buf: MeshBuffer,
  x: number,
  z: number,
  t: number,
  colour: Vec3,
  reduced: boolean
): void {
  const y = 4.5 + (reduced ? 0 : Math.sin(t / 300) * 0.4);
  box(buf, x - 0.12, 0, z - 0.12, x + 0.12, y, z + 0.12, [
    colour[0] * 0.7,
    colour[1] * 0.7,
    colour[2] * 0.7,
  ]);
  box(buf, x - 0.5, y, z - 0.5, x + 0.5, y + 1.0, z + 0.5, colour, colour, 1);
}

/** The guidance line on the road (W16): a glowing ribbon over what is still ahead, chevrons
 *  every few metres so the direction reads at a glance, a pad at the end. Sits just above the
 *  lane dashes so it never z-fights the carriageway. */
export function routeMesh(
  buf: MeshBuffer,
  path: readonly Point[],
  colour: Vec3,
  t: number,
  reduced: boolean
): void {
  if (path.length < 2) return;
  ribbon(buf, path, 2.2, colour, 0.14, true, 0.85);
  // chevrons: short bright bars that creep forward (a Google-Maps-style flow)
  const phase = reduced ? 0 : (t / 90) % 9;
  let carry = phase;
  const bright: Vec3 = [
    Math.min(1, colour[0] + 0.5),
    Math.min(1, colour[1] + 0.5),
    Math.min(1, colour[2] + 0.5),
  ];
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i]!;
    const b = path[i + 1]!;
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const l = Math.hypot(dx, dz);
    if (l < 0.01) continue;
    const ux = dx / l;
    const uz = dz / l;
    let d = carry;
    while (d + 1.6 < l) {
      ribbon(
        buf,
        [
          [a[0] + ux * d, a[1] + uz * d],
          [a[0] + ux * (d + 1.6), a[1] + uz * (d + 1.6)],
        ],
        1.1,
        bright,
        0.16,
        false,
        1
      );
      d += 9;
    }
    carry = d - l;
  }
  const end = path[path.length - 1]!;
  disc(buf, end[0], end[1], 2.6, colour, 0.15, 14, 0.9);
}
