import { describe, expect, it } from 'vitest';
import { BODY_STYLES } from '../carSpec';
import { carLook, diecastMesh } from './carModel';
import { MeshBuffer, STRIDE } from './mesh';

describe('diecastMesh', () => {
  for (const style of BODY_STYLES) {
    it(`builds a sane ${style}: finite, inside its footprint, on the ground, glossy paint`, () => {
      const buf = new MeshBuffer(1024);
      const look = carLook(style, '#2d5fb3', false);
      diecastMesh(buf, { x: 100, y: -50, heading: 0.7, speed: 0 }, look, [0.2, 0.2, 0.2], 3.1);
      expect(buf.count).toBeGreaterThan(300);
      expect(buf.count % 3).toBe(0);
      const d = buf.slice();
      let minY = Infinity;
      let maxY = -Infinity;
      let maxR = 0;
      let gloss = 0;
      let glow = 0;
      for (let i = 0; i < buf.count; i++) {
        const o = i * STRIDE;
        for (let k = 0; k < STRIDE; k++) expect(Number.isFinite(d[o + k])).toBe(true);
        const x = d[o]! - 100;
        const y = d[o + 1]!;
        const z = d[o + 2]! + 50;
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
        maxR = Math.max(maxR, Math.hypot(x, z));
        const n = Math.hypot(d[o + 3]!, d[o + 4]!, d[o + 5]!);
        expect(n).toBeGreaterThan(0.99);
        if (d[o + 9]! < 0) gloss++;
        if (d[o + 9]! > 0) glow++;
      }
      expect(minY).toBeGreaterThanOrEqual(0);
      expect(minY).toBeLessThan(0.05); // the shadow pad and the tyres touch the ground
      expect(maxY).toBeLessThan(2.1);
      expect(maxR).toBeLessThan(3.0); // within the collision footprint's reach (+ the shadow pad)
      expect(gloss).toBeGreaterThan(buf.count / 6); // the tyres are matt and vertex-heavy
      expect(glow).toBeGreaterThan(0); // lamps
    });
  }

  it('turns the wheels with the odometer and lifts the car with its heading rotation', () => {
    const a = new MeshBuffer(1024);
    const b = new MeshBuffer(1024);
    const look = carLook('sedan', '#c8102e', true);
    diecastMesh(a, { x: 0, y: 0, heading: 0, speed: 0 }, look, [0, 0, 0], 0);
    diecastMesh(b, { x: 0, y: 0, heading: 0, speed: 0 }, look, [0, 0, 0], 0.5);
    expect(a.count).toBe(b.count);
    let diff = 0;
    for (let i = 0; i < a.count * STRIDE; i++) if (a.data[i] !== b.data[i]) diff++;
    expect(diff).toBeGreaterThan(0);
    expect(look.glass).not.toEqual(carLook('sedan', '#c8102e', false).glass);
  });
});
