export interface ScanCandidate {
  brand: string;
  model: string | null;
  variant: string | null;
  series: string | null;
  scale: string | null;
  confidence: number; // 0-1
  notes: string | null;
}

export type ScanKind = 'single' | 'group';

/** Result of the ai-scan v2 Edge Function (F-03). */
export interface AiScanResult {
  candidates: ScanCandidate[];
  quota_remaining: number;
  job_id: string | null;
}

/** Thrown when scanning is switched off (the `ai_scan` / `ai_scan_group` kill switch, D-018). */
export class ScanUnavailableError extends Error {
  readonly code = 'feature_disabled';
  constructor(message = 'AI scan is currently unavailable.') {
    super(message);
    this.name = 'ScanUnavailableError';
  }
}

/** Thrown when the scan is blocked by quota so the UI can show the paywall (F-03, S3-06). */
export class ScanQuotaError extends Error {
  readonly code = 'scan_quota_exhausted';
  readonly plan: string;
  constructor(plan: string, message = 'You have used all your scans for this period.') {
    super(message);
    this.name = 'ScanQuotaError';
    this.plan = plan;
  }
}

/** Result of the `ai-enhance` Edge Function (F-03b, D-124): the new `item_render` media row. */
export interface AiRenderResult {
  media_id: string;
  job_id: string | null;
  model: string | null;
}

/** Thrown when gallery shots are switched off (the `ai_enhance` kill switch, D-018). */
export class RenderUnavailableError extends Error {
  readonly code = 'feature_disabled';
  constructor(message = 'AI gallery shots are switched off right now.') {
    super(message);
    this.name = 'RenderUnavailableError';
  }
}

/** Thrown when the per-item / per-day render cap is reached (cost guard in the function). */
export class RenderLimitError extends Error {
  readonly code = 'render_limit';
  constructor(message = 'This car has been enhanced enough for today.') {
    super(message);
    this.name = 'RenderLimitError';
  }
}

/** A provider-side failure (the model refused, a quota or balance ran out…) with the function's
 *  one-line reason, shown outside production so the owner sees why without opening the job row. */
export class AiProviderError extends Error {
  readonly code = 'provider_failed';
  readonly detail: string;
  constructor(message: string, detail: string) {
    super(message);
    this.name = 'AiProviderError';
    this.detail = detail;
  }
}
