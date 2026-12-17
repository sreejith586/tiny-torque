'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { addCollectionItems } from '@/domain/garage';
import { removeMedia, uploadItemMedia, uploadScanMedia } from '@/domain/media';
import { compressImage } from '@/lib/image';
import {
  enhanceItem,
  recordScanAccepted,
  RenderUnavailableError,
  scanErrorMessage,
  scanMedia,
  type ScanCandidate,
} from '@/domain/ai';
import { CameraIcon } from '@/components/icons';

// Editable review row: a scan candidate plus an "include" checkbox and the
// same fields the manual add-car form exposes, so the user can fix anything
// the model got wrong (or unchecked) before saving.
interface ReviewRow extends ScanCandidate {
  id: string; // client-only key
  include: boolean;
}

function confidenceLabel(c: number): { label: string; className: string } {
  if (c >= 0.75) return { label: 'High confidence', className: 'confidence-high' };
  if (c >= 0.4) return { label: 'Medium confidence', className: 'confidence-medium' };
  return { label: 'Low confidence — check this one', className: 'confidence-low' };
}

export default function BatchScanPage() {
  const supabase = createClient();
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [rows, setRows] = useState<ReviewRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // The metered scan job behind the current review list (MV-S11-04) — told how many of its
  // candidates were saved, for the scan-share / acceptance KPIs.
  const [scanJobId, setScanJobId] = useState<string | null>(null);
  // F-03b (MV-S11-06): after the cars are saved, each gets an AI gallery shot made from the scan
  // photo — a few seconds each, so the screen counts them and lets the collector skip ahead.
  const [enhancing, setEnhancing] = useState<{ done: number; total: number } | null>(null);
  const skipEnhancing = useRef(false);

  function handlePhotoSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoFile(file);
    setPhotoPreview(URL.createObjectURL(file));
    setRows([]);
    setScanJobId(null);
    setError(null);
  }

  async function handleScan() {
    if (!photoFile) return;
    setScanning(true);
    setError(null);
    try {
      // F-03 / MV-S11-04: the photo goes to private storage and the metered `ai-scan` Edge
      // Function reads it by id — quota, kill switch and cost log live there. (The Phase-1
      // base64 `scan-photo` call had none of the three.) Group scan = one scan, however many cars.
      const { data: userData } = await supabase.auth.getUser();
      const userId = userData.user?.id;
      if (!userId) throw new Error('You need to be signed in.');
      const blob = await compressImage(photoFile);
      const upload = await uploadScanMedia(supabase, userId, blob, { bytes: blob.size });
      let candidates: ScanCandidate[] = [];
      try {
        const result = await scanMedia(supabase, upload.id, 'group');
        candidates = result.candidates;
        setScanJobId(result.job_id);
      } finally {
        // The function has read it (or refused); the working copy is not kept either way.
        await removeMedia(supabase, upload).catch(() => {});
      }
      if (candidates.length === 0) {
        setError('No cars were recognizable in this photo. Try a clearer or closer shot.');
      }
      setRows(
        candidates.map((c, i) => ({
          ...c,
          // The function answers "Unknown" when it can't read a brand (ai-scan/lib.ts). Show an
          // empty field instead so the car is saved with a real brand, not the placeholder.
          brand: /^unknown$/i.test(c.brand.trim()) ? '' : c.brand,
          id: `${Date.now()}-${i}`,
          include: true,
        }))
      );
    } catch (err) {
      // Never surface raw infrastructure errors (Edge Function / network) to users — log for
      // diagnostics, show friendly copy: out of scans, switched off, or try again.
      console.error('Photo scan failed:', err);
      setError(scanErrorMessage(err));
    } finally {
      setScanning(false);
    }
  }

  function updateRow(id: string, patch: Partial<ReviewRow>) {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }

  function removeRow(id: string) {
    setRows((prev) => prev.filter((r) => r.id !== id));
  }

  const includedCount = rows.filter((r) => r.include).length;

  async function handleSaveAll() {
    setError(null);
    const toSave = rows.filter((r) => r.include);
    if (toSave.some((r) => !r.brand.trim())) {
      setError("Add a brand for every car you want to save — or untick the ones you can't place.");
      return;
    }
    setSaving(true);
    try {
      const { data: userData } = await supabase.auth.getUser();
      const userId = userData.user?.id;
      if (!userId) throw new Error('You need to be signed in.');

      const items = await addCollectionItems(
        supabase,
        userId,
        toSave.map((r) => ({
          brand: r.brand,
          model: r.model,
          variant: r.variant,
          series: r.series,
          scale: r.scale,
        }))
      );

      // The same source photo backs every car detected in it — compress once, attach a media
      // row (its own storage object) to each created item (D-010).
      const uploads: Array<{ itemId: string; mediaId: string }> = [];
      if (photoFile && items.length > 0) {
        const blob = await compressImage(photoFile);
        for (const item of items) {
          const media = await uploadItemMedia(supabase, userId, item.id, blob, {
            bytes: blob.size,
          });
          uploads.push({ itemId: item.id, mediaId: media.id });
        }
      }

      // Best-effort: a failed KPI write must not undo a successful save.
      if (scanJobId && items.length > 0) {
        await recordScanAccepted(supabase, scanJobId, items.length).catch(() => {});
      }

      // F-03b: the AI gallery shot for each saved car, one at a time (the function meters and
      // caps them). Best-effort — a failure leaves the collector's own photo as the main picture,
      // and the item page can ask again. Stops at the first "switched off" answer so a dark flag
      // costs one round-trip, not one per car.
      if (uploads.length > 0) {
        setEnhancing({ done: 0, total: uploads.length });
        for (const [i, u] of uploads.entries()) {
          if (skipEnhancing.current) break;
          try {
            await enhanceItem(supabase, u.itemId, u.mediaId);
          } catch (err) {
            if (err instanceof RenderUnavailableError) break;
            console.warn('Gallery shot skipped:', err);
          }
          setEnhancing({ done: i + 1, total: uploads.length });
        }
      }

      router.push('/garage');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save these cars. Try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <main style={{ padding: '20px 16px', flex: 1 }}>
      <h1 style={{ fontSize: 24 }}>Batch photo scan</h1>
      <p className="muted" style={{ marginTop: 4 }}>
        Take one photo of several cars on a table or shelf. We&apos;ll identify each one — review
        and edit before adding them to your garage.
      </p>

      {!photoPreview && (
        <button
          type="button"
          className="btn-secondary"
          style={{
            marginTop: 20,
            width: '100%',
            height: 140,
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
          onClick={() => fileInputRef.current?.click()}
        >
          <CameraIcon size={28} />
          <span>Choose a photo</span>
        </button>
      )}

      {photoPreview && (
        <div style={{ marginTop: 20 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={photoPreview}
            alt=""
            style={{ width: '100%', maxHeight: 320, objectFit: 'cover', borderRadius: 12 }}
          />
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => fileInputRef.current?.click()}
            >
              Choose a different photo
            </button>
            {rows.length === 0 && (
              <button
                type="button"
                className="btn-primary"
                onClick={handleScan}
                disabled={scanning}
              >
                {scanning ? 'Scanning…' : 'Scan photo'}
              </button>
            )}
          </div>
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handlePhotoSelect}
        style={{ display: 'none' }}
      />

      {error && (
        <p className="field-error" style={{ marginTop: 16 }}>
          {error}
        </p>
      )}

      {rows.length > 0 && (
        <div style={{ marginTop: 24 }}>
          <h2 style={{ fontSize: 18 }}>
            Found {rows.length} {rows.length === 1 ? 'car' : 'cars'} — review before saving
          </h2>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 12 }}>
            {rows.map((row) => {
              const conf = confidenceLabel(row.confidence);
              return (
                <div
                  key={row.id}
                  className="scan-review-card"
                  style={{ border: '1px solid var(--border)', borderRadius: 12, padding: 14 }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    }}
                  >
                    <label className="toggle-row" style={{ margin: 0 }}>
                      <input
                        type="checkbox"
                        style={{ width: 'auto' }}
                        checked={row.include}
                        onChange={(e) => updateRow(row.id, { include: e.target.checked })}
                      />
                      <span>Add this car</span>
                    </label>
                    <span className={conf.className} style={{ fontSize: 12 }}>
                      {conf.label} ({Math.round(row.confidence * 100)}%)
                    </span>
                  </div>

                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '1fr 1fr',
                      gap: 8,
                      marginTop: 10,
                    }}
                  >
                    <div>
                      <label style={{ fontSize: 12 }}>Brand</label>
                      <input
                        value={row.brand}
                        placeholder="e.g. Hot Wheels"
                        onChange={(e) => updateRow(row.id, { brand: e.target.value })}
                      />
                    </div>
                    <div>
                      <label style={{ fontSize: 12 }}>Model</label>
                      <input
                        value={row.model ?? ''}
                        onChange={(e) => updateRow(row.id, { model: e.target.value || null })}
                      />
                    </div>
                    <div>
                      <label style={{ fontSize: 12 }}>Variant / color</label>
                      <input
                        value={row.variant ?? ''}
                        onChange={(e) => updateRow(row.id, { variant: e.target.value || null })}
                      />
                    </div>
                    <div>
                      <label style={{ fontSize: 12 }}>Series</label>
                      <input
                        value={row.series ?? ''}
                        onChange={(e) => updateRow(row.id, { series: e.target.value || null })}
                      />
                    </div>
                  </div>

                  {row.notes && (
                    <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>
                      Note: {row.notes}
                    </p>
                  )}

                  <button
                    type="button"
                    className="btn-danger"
                    style={{ marginTop: 10, fontSize: 12 }}
                    onClick={() => removeRow(row.id)}
                  >
                    Remove from list
                  </button>
                </div>
              );
            })}
          </div>

          <button
            type="button"
            className="btn-primary"
            style={{ marginTop: 20, width: '100%' }}
            disabled={saving || includedCount === 0}
            onClick={handleSaveAll}
          >
            {saving
              ? enhancing
                ? `Creating gallery shot ${Math.min(enhancing.done + 1, enhancing.total)} of ${enhancing.total}…`
                : 'Saving…'
              : `Add ${includedCount} ${includedCount === 1 ? 'car' : 'cars'} to garage`}
          </button>
          {saving && enhancing && (
            <p className="muted" style={{ fontSize: 12, marginTop: 8, textAlign: 'center' }}>
              Your cars are saved. Each gallery shot takes a few seconds —{' '}
              <button
                type="button"
                onClick={() => {
                  skipEnhancing.current = true;
                  router.push('/garage');
                }}
                style={{
                  background: 'none',
                  border: 0,
                  padding: 0,
                  color: 'var(--orange)',
                  font: 'inherit',
                  textDecoration: 'underline',
                  cursor: 'pointer',
                }}
              >
                skip to my garage
              </button>
              .
            </p>
          )}
        </div>
      )}
    </main>
  );
}
