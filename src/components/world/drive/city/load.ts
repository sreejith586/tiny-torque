// Fetch + parse + index a district, once per page life (MV-W14-02). The file is a static asset
// (public/world/districts/<id>.json, ~250 KB gzipped for MG Road) — never in the JS bundle.
import { parseDistrict } from './types';
import { buildWorld, type World } from './world';

const cache = new Map<string, Promise<World>>();

export function loadWorld(id: string): Promise<World> {
  let p = cache.get(id);
  if (!p) {
    p = fetch(`/world/districts/${encodeURIComponent(id)}.json`, { cache: 'force-cache' })
      .then(async (res) => {
        if (!res.ok) throw new Error(`district ${id}: ${res.status}`);
        return parseDistrict(await res.json());
      })
      .then(buildWorld);
    cache.set(id, p);
    p.catch(() => cache.delete(id));
  }
  return p;
}
