// AI scan service (F-03). The screen uses the metered `ai-scan` function only (MV-S11-04); the
// Phase-1 base64 `scan-photo` path is gone.
import type { Client } from '@/lib/supabase/types';
import * as repo from './repo';
import {
  AiProviderError,
  RenderLimitError,
  RenderUnavailableError,
  ScanQuotaError,
  ScanUnavailableError,
} from './types';
import type { AiRenderResult, AiScanResult, ScanCandidate, ScanKind } from './types';

/** Scan an already-uploaded media row with the metered `ai-scan` Edge Function (F-03): quota,
 *  kill switch and cost log all live there. Throws ScanQuotaError / ScanUnavailableError. */
export async function scanMedia(
  supabase: Client,
  mediaId: string,
  kind: ScanKind = 'single'
): Promise<AiScanResult> {
  return repo.invokeAiScan(supabase, mediaId, kind);
}

export const recordScanAccepted = repo.recordScanAccepted;

/** Outside production (preview, staging, local) the screens append the provider's own reason to
 *  a failure, so a refusal, quota or balance problem is read off the screen, not the job row. */
export const SHOW_PROVIDER_DETAIL = process.env.NEXT_PUBLIC_VERCEL_ENV !== 'production';

function withDetail(copy: string, err: unknown, showDetail: boolean): string {
  if (showDetail && err instanceof AiProviderError && err.detail) return `${copy} (${err.detail})`;
  return copy;
}

/** Pure: what the scan screen says for each way a scan can fail. Never raw infrastructure text
 *  for collectors; the provider's reason follows in brackets where `showDetail` is on. */
export function scanErrorMessage(err: unknown, showDetail = SHOW_PROVIDER_DETAIL): string {
  if (err instanceof ScanQuotaError) {
    return 'You’ve used your scans for now. Add this car by hand — your scans come back within 30 days.';
  }
  if (err instanceof ScanUnavailableError) {
    return 'Photo scanning is switched off right now. Add the car by hand instead.';
  }
  return withDetail(
    'We couldn’t scan this photo right now. Please try again in a little while.',
    err,
    showDetail
  );
}

/** Ask for an AI gallery shot of one of the caller's cars (F-03b, MV-S11-06, D-124). The
 *  function reads the photo by id, calls the image model, stores the result as an `item_render`
 *  media row and meters the job. Throws RenderUnavailableError / RenderLimitError. */
export async function enhanceItem(
  supabase: Client,
  itemId: string,
  mediaId?: string | null
): Promise<AiRenderResult> {
  return repo.invokeAiEnhance(supabase, itemId, mediaId);
}

/** Pure: what the screen says when a gallery shot cannot be made. Never raw infrastructure text
 *  for collectors; the provider's reason follows in brackets where `showDetail` is on. */
export function renderErrorMessage(err: unknown, showDetail = SHOW_PROVIDER_DETAIL): string {
  if (err instanceof RenderUnavailableError) {
    return 'AI gallery shots are switched off right now — your own photo stays as the main picture.';
  }
  if (err instanceof RenderLimitError) {
    return 'This car has been enhanced enough for today. Try again tomorrow.';
  }
  return withDetail(
    'We couldn’t create the gallery shot right now. Your photo stays as the main picture.',
    err,
    showDetail
  );
}

export type { AiRenderResult, AiScanResult, ScanCandidate, ScanKind };
export {
  AiProviderError,
  RenderLimitError,
  RenderUnavailableError,
  ScanQuotaError,
  ScanUnavailableError,
} from './types';

export {
  listRecentScanJobs,
  scanCostThisMonth,
  listRecentRenderJobs,
  renderCostThisMonth,
} from './repo';
