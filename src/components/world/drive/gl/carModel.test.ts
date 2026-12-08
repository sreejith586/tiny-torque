import { describe, expect, it } from 'vitest';
import { DiecastCache, carLook, diecastMesh } from './carModel';
import { SHAPES, SHAPE_KEYS } from './carShapes';
import { MeshBuffer, STRIDE } from './mesh';

describe('diecastMesh', () => {
  for (const shape of SHAPE_KEYS) {
    it(`builds a sane ${shape}: finite, inside its footprint, on the ground, glossy paint`, () => {
      const buf = new MeshBuffer(1024);
      const look = carLook(shape, '#2d5fb3', false);
      diecastMesh(buf, { x: 100, y: -50, heading: 0.7 }, look, [0.2, 0.2, 0.2], 3.1);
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
      const sh = SHAPES[shape];
      expect(minY).toBeGreaterThanOrEqual(0);
      expect(minY).toBeLessThan(0.05); // the shadow pad and the tyres touch the ground
      expect(maxY).toBeLessThan(sh.cabin.roof + 0.4);
      expect(maxR).toBeLessThan(Math.hypot(sh.halfL + 0.5, sh.halfW + 0.3));
      expect(gloss).toBeGreaterThan(buf.count / 6); // the tyres are matt and vertex-heavy
      expect(glow).toBe(0); // by day the lamps are glossy lenses, not lit
    });
  }

  it('lights the lamps at night, turns the wheels with the odometer', () => {
    const a = new MeshBuffer(1024);
    const b = new MeshBuffer(1024);
    const look = carLook('sedan', '#c8102e', true);
    diecastMesh(a, { x: 0, y: 0, heading: 0 }, look, [0, 0, 0], 0);
    diecastMesh(b, { x: 0, y: 0, heading: 0 }, look, [0, 0, 0], 0.5);
    expect(a.count).toBe(b.count);
    let diff = 0;
    let glow = 0;
    for (let i = 0; i < a.count * STRIDE; i++) {
      if (a.data[i] !== b.data[i]) diff++;
      if (i % STRIDE === 9 && a.data[i]! > 0) glow++;
    }
    expect(diff).toBeGreaterThan(0);
    expect(glow).toBeGreaterThan(0);
    expect(look.glass).not.toEqual(carLook('sedan', '#c8102e', false).glass);
  });

  it('is cheaper at traffic detail and the same car at either level', () => {
    const look = carLook('suv', '#eeeeea', false);
    const full = new MeshBuffer(1024);
    const lite = new MeshBuffer(1024);
    diecastMesh(full, { x: 0, y: 0, heading: 0 }, look, [0, 0, 0], 0, 'full');
    diecastMesh(lite, { x: 0, y: 0, heading: 0 }, look, [0, 0, 0], 0, 'traffic');
    expect(lite.count).toBeLessThan(full.count * 0.7);
    expect(lite.count).toBeGreaterThan(600);
  });

  it('stamps a cached model where a direct build would put it', () => {
    const cache = new DiecastCache(4);
    const look = carLook('hatch', '#2b4f8f', false);
    const pose = { x: 40, y: -12, heading: 1.1 };
    const direct = new MeshBuffer(1024);
    diecastMesh(direct, pose, look, [0.1, 0.1, 0.1], 0, 'traffic');
    const stamped = new MeshBuffer(1024);
    cache.stamp(stamped, look, [0.1, 0.1, 0.1], 'traffic', pose, 0);
    expect(stamped.count).toBe(direct.count);
    for (let i = 0; i < direct.count * STRIDE; i += 97)
      expect(stamped.data[i]).toBeCloseTo(direct.data[i]!, 4);
    // the same look again comes from the cache (one build set per key)
    const again = new MeshBuffer(1024);
    cache.stamp(again, look, [0.1, 0.1, 0.1], 'traffic', pose, 3);
    expect(again.count).toBe(direct.count);
    expect(cache.phase(0, 'hatch')).toBe(0);
    expect(cache.phase(SHAPES.hatch.wheelR * ((2 * Math.PI) / 5) * 0.99, 'hatch')).toBe(3);
  });
});
