import { describe, expect, it } from 'vitest';
import { carSpecFor, isBodyStyle } from './carSpec';
import { DIECAST_PAINTS } from './city/palette';

describe('carSpecFor', () => {
  it('reads the body style from the catalogue name', () => {
    expect(carSpecFor('Hot Wheels', 'Nissan Skyline GT-R (R34)').style).toBe('coupe');
    expect(carSpecFor('Matchbox', 'Land Rover Defender 110').style).toBe('suv');
    expect(carSpecFor('Tomica', 'Toyota Land Cruiser').style).toBe('suv');
    expect(carSpecFor('Mini GT', 'Porsche 911 GT3 RS').style).toBe('coupe');
    expect(carSpecFor('Hot Wheels', 'Toyota Hilux').style).toBe('pickup');
    expect(carSpecFor('Greenlight', 'VW T2 Kombi').style).toBe('van');
    expect(carSpecFor('Hot Wheels', 'Suzuki Swift Sport').style).toBe('hatch');
    expect(carSpecFor('Maisto', 'Toyota Camry').style).toBe('sedan'); // nothing matched
  });

  it('is not fooled by digits inside other numbers or brands', () => {
    // "86" is a coupe only as its own token; "Mini GT" is a brand, the 911 wins over it
    expect(carSpecFor('Kyosho', 'Toyota 86').style).toBe('coupe');
    expect(carSpecFor('Kyosho', 'Datsun 1986 Pickup').style).toBe('pickup');
    expect(carSpecFor('Mini GT', 'Porsche 911').style).toBe('coupe');
  });

  it('paints well-known liveries and hashes the rest from the diecast paints', () => {
    expect(carSpecFor('Hot Wheels', 'Nissan Skyline GT-R (R34)').paint).toBe('#2d5fb3');
    expect(carSpecFor('Mini GT', 'Porsche 911 GT3 RS').paint).toBe('#3f8f3e');
    const a = carSpecFor('Maisto', 'Toyota Camry').paint;
    expect(DIECAST_PAINTS).toContain(a);
    expect(carSpecFor('Maisto', 'Toyota Camry').paint).toBe(a); // stable
  });

  it('handles an empty model', () => {
    const s = carSpecFor('Hot Wheels', null);
    expect(isBodyStyle(s.style)).toBe(true);
    expect(s.paint).toMatch(/^#[0-9a-f]{6}$/);
    expect(isBodyStyle('tank')).toBe(false);
  });
});
