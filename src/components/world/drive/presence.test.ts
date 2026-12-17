import { describe, expect, it } from 'vitest';
import { HEARTBEAT_MS, SEND_EVERY_MS, parsePresence, shouldSend } from './presence';

const good = {
  h: 'diecast_dxb',
  n: 'Rafiq',
  c: 'Toyota Supra',
  s: 'supra',
  p: '#c21e2a',
  x: 120.4,
  y: -40.1,
  hd: 1.2,
  v: 8,
  t: 1_700_000_000_000,
};

describe('parsePresence', () => {
  it('reads the other drivers, skips the viewer and anything malformed', () => {
    const list = parsePresence(
      {
        me: [good],
        u2: [{ ...good, h: 'blr_castings', n: 'Meera' }],
        u3: [{ ...good, s: 'tank' }], // unknown shape
        u4: [{ ...good, x: Number.POSITIVE_INFINITY }],
        u5: [{ ...good, p: 'red' }],
        u6: [],
        u7: [
          { ...good, n: 'First' },
          { ...good, n: 'Latest' },
        ], // the last meta wins
      },
      'me'
    );
    expect(list.map((c) => c.id).sort()).toEqual(['u2', 'u7']);
    const meera = list.find((c) => c.id === 'u2')!;
    expect(meera.name).toBe('Meera');
    expect(meera.shape).toBe('supra');
    expect(meera.paint).toBe('#c21e2a');
    expect(meera.heading).toBe(1.2);
    expect(list.find((c) => c.id === 'u7')!.name).toBe('Latest');
  });
});

describe('shouldSend', () => {
  const pose = { x: 0, y: 0, heading: 0, speed: 0 };
  it('sends the first pose, then at most once a second while moving', () => {
    expect(shouldSend(null, pose, 0)).toBe(true);
    const last = { pose, at: 0 };
    expect(shouldSend(last, { ...pose, x: 3 }, 400)).toBe(false);
    expect(shouldSend(last, { ...pose, x: 3 }, SEND_EVERY_MS)).toBe(true);
    expect(shouldSend(last, { ...pose, x: 0.2 }, SEND_EVERY_MS)).toBe(false); // not moved
    expect(shouldSend(last, { ...pose, heading: 0.2 }, SEND_EVERY_MS)).toBe(true);
    expect(shouldSend(last, { ...pose, speed: 4 }, SEND_EVERY_MS)).toBe(true);
  });
  it('heartbeats while parked', () => {
    const last = { pose, at: 0 };
    expect(shouldSend(last, pose, HEARTBEAT_MS - 1)).toBe(false);
    expect(shouldSend(last, pose, HEARTBEAT_MS)).toBe(true);
  });
});
