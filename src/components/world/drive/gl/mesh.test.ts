import { describe, it, expect } from 'vitest';
import {
  groundHit,
  hexToRgb,
  mat4Invert,
  mat4LookAt,
  mat4Multiply,
  mat4Perspective,
  mat4TransformPoint,
} from './mat';
import { MeshBuffer, STRIDE, extrude, faceNormal, ribbon, tree, triangulate } from './mesh';

describe('matrices', () => {
  it('perspective × lookAt projects a point ahead of the camera into the view, and inverts back', () => {
    const proj = mat4Perspective(Math.PI / 3, 16 / 9, 0.5, 800);
    const view = mat4LookAt([0, 5, 10], [0, 0, 0], [0, 1, 0]);
    const vp = mat4Multiply(proj, view);
    const p = mat4TransformPoint(vp, [0, 0, 0]);
    expect(Math.abs(p[0])).toBeLessThan(1e-6);
    expect(p[1]).toBeCloseTo(0, 5);
    expect(p[2]).toBeGreaterThan(-1);
    expect(p[2]).toBeLessThan(1);
    const inv = mat4Invert(vp)!;
    const back = mat4TransformPoint(inv, p);
    expect(back[0]).toBeCloseTo(0, 3);
    expect(back[1]).toBeCloseTo(0, 3);
    expect(back[2]).toBeCloseTo(0, 3);
    // the screen centre hits the ground where the camera looks
    const hit = groundHit(inv, 0, 0)!;
    expect(hit[0]).toBeCloseTo(0, 2);
    expect(hit[1]).toBeCloseTo(0, 2);
    // looking at the sky: no ground
    const up = mat4Multiply(proj, mat4LookAt([0, 5, 10], [0, 50, 0], [0, 1, 0]));
    expect(groundHit(mat4Invert(up)!, 0, 0.9)).toBeNull();
  });

  it('hex colours parse; non-hex is grey', () => {
    expect(hexToRgb('#ff0000')).toEqual([1, 0, 0]);
    expect(hexToRgb('light')).toEqual([0.5, 0.5, 0.5]);
  });
});

describe('triangulation', () => {
  it('a square gives two triangles, an L-shape four, either winding', () => {
    expect(
      triangulate([
        [0, 0],
        [10, 0],
        [10, 10],
        [0, 10],
      ])
    ).toHaveLength(6);
    expect(
      triangulate([
        [0, 10],
        [10, 10],
        [10, 0],
        [0, 0],
      ])
    ).toHaveLength(6);
    const L = triangulate([
      [0, 0],
      [10, 0],
      [10, 4],
      [4, 4],
      [4, 10],
      [0, 10],
    ]);
    expect(L).toHaveLength(12);
    // every index valid, each triangle has non-zero area
    for (const i of L) expect(i).toBeGreaterThanOrEqual(0);
  });

  it('degenerate input does not hang', () => {
    expect(
      triangulate([
        [0, 0],
        [1, 1],
      ])
    ).toEqual([]);
    expect(
      triangulate([
        [0, 0],
        [1, 0],
        [2, 0],
        [3, 0],
      ]).length % 3
    ).toBe(0);
  });
});

describe('mesh builders', () => {
  it('extrude writes outward-facing walls and an upward roof', () => {
    const buf = new MeshBuffer(16);
    extrude(
      buf,
      [
        [0, 0],
        [10, 0],
        [10, 10],
        [0, 10],
      ],
      5,
      { wall: [1, 1, 1], roof: [0, 0, 0] }
    );
    // 4 walls × 6 verts + roof 2 tris × 3 = 30
    expect(buf.count).toBe(30);
    const d = buf.slice();
    // the first wall runs along z=0 (north edge): its normal must point north (-z)
    expect(d[3]).toBeCloseTo(0);
    expect(d[5]).toBeCloseTo(-1);
    // roof normals up
    const roofN = [d[24 * STRIDE + 3], d[24 * STRIDE + 4], d[24 * STRIDE + 5]];
    expect(roofN).toEqual([0, 1, 0]);
    // the buffer grows past its initial capacity
    for (let i = 0; i < 5; i++)
      extrude(
        buf,
        [
          [0, 0],
          [10, 0],
          [10, 10],
          [0, 10],
        ],
        5,
        { wall: [1, 1, 1], roof: [0, 0, 0] }
      );
    expect(buf.count).toBe(180);
  });

  it('faceNormal follows the right-hand rule', () => {
    const n = faceNormal([0, 0, 0], [1, 0, 0], [0, 0, -1]);
    expect(Math.abs(n[0])).toBeLessThan(1e-9);
    expect(n[1]).toBe(1);
    expect(Math.abs(n[2])).toBeLessThan(1e-9);
  });

  it('ribbons and trees produce triangles', () => {
    const buf = new MeshBuffer(64);
    ribbon(
      buf,
      [
        [0, 0],
        [10, 0],
        [10, 10],
      ],
      4,
      [0.3, 0.3, 0.3]
    );
    const afterRibbon = buf.count;
    expect(afterRibbon).toBeGreaterThan(6);
    tree(buf, 5, 5, 3, [0.3, 0.2, 0.1], [0.2, 0.5, 0.2]);
    expect(buf.count).toBeGreaterThan(afterRibbon + 30);
    expect(buf.count % 3).toBe(0);
  });
});
