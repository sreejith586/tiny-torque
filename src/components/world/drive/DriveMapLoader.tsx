'use client';

// The canvas map is client-only and loaded on demand (MV-W13-03, D-101 bundle budgets): the
// /world/drive route ships the engine + painter only to the browser, never in the server render.
import dynamic from 'next/dynamic';
import type { DriveWorldData } from './DriveMap';

const DriveMap = dynamic(() => import('./DriveMap'), {
  ssr: false,
  loading: () => (
    <div className="empty-state" style={{ minHeight: 320 }}>
      <p>Starting the engine…</p>
    </div>
  ),
});

export default function DriveMapLoader({ data }: { data: DriveWorldData }) {
  return <DriveMap data={data} />;
}
