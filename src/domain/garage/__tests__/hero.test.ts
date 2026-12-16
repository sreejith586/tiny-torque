import { describe, it, expect } from 'vitest';
import { heroMedia, galleryMedia } from '../hero';

const photo = { id: 'p1' };
const photo2 = { id: 'p2' };
const render = { id: 'r1' };

describe('garage heroMedia / galleryMedia (F-03b, MV-S11-06)', () => {
  it('prefers the AI gallery shot as the main picture', () => {
    expect(heroMedia({ media: [photo, photo2], render })).toBe(render);
  });
  it('falls back to the first photo without a render', () => {
    expect(heroMedia({ media: [photo, photo2], render: null })).toBe(photo);
    expect(heroMedia({ media: [photo] })).toBe(photo);
  });
  it('is undefined for a car with no picture', () => {
    expect(heroMedia({ media: [], render: null })).toBeUndefined();
  });
  it('pages the render first, then the photos in their order', () => {
    expect(galleryMedia({ media: [photo, photo2], render })).toEqual([render, photo, photo2]);
    expect(galleryMedia({ media: [photo, photo2], render: null })).toEqual([photo, photo2]);
  });
});
