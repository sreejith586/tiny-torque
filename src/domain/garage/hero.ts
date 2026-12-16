// Which picture stands for a car (F-03b, D-124). Pure — unit-tested in __tests__/hero.test.ts.
import type { DisplayMedia, GarageItem } from './types';

type Pictures = Pick<GarageItem, 'media' | 'render'>;

/** The main picture: the AI gallery shot when the item has one, else the collector's first photo.
 *  Undefined when the car has no picture at all (the No-Photo placeholder renders then). */
export function heroMedia(item: Pictures): DisplayMedia | undefined {
  return item.render ?? item.media[0];
}

/** Everything to page through on a card or the item page: the gallery shot first, then the
 *  collector's own photos in their order. */
export function galleryMedia(item: Pictures): DisplayMedia[] {
  return item.render ? [item.render, ...item.media] : item.media;
}
