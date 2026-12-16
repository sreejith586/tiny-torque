// Pure helpers for the ai-enhance Edge Function (F-03b, MV-S11-06, D-124). No network, no
// Supabase — everything here is unit-tested offline in lib.test.ts.

/** Bumped whenever the prompt changes, so a job row says which wording made its picture. */
export const PROMPT_VERSION = 'v1';

/** Gemini's image model. Nano Banana 2 (D-117, 2026-12-16): on the same Majorette card it matched
 *  Pro's composition — pack behind, loose car in front, legible card text — in 7.7 s for ≈ $0.09,
 *  against Pro's $0.16 (same picture), Flash's $0.04 (left the car sealed; retires Oct 2026) and
 *  fal Kontext's $0.04 (garbled lettering). `GEMINI_IMAGE_MODEL` still overrides it. */
export const DEFAULT_MODEL = 'gemini-3.1-flash-image-preview';

export interface RenderSubject {
  brand: string;
  model?: string | null;
  variant?: string | null;
  series?: string | null;
  scale?: string | null;
  color?: string | null;
  card_type?: string | null;
}

/** One line naming the car, from whatever fields the item has. */
export function describeSubject(s: RenderSubject): string {
  const name = [s.brand, s.model, s.variant].filter((v) => v && v.trim()).join(' ');
  const extras = [
    s.color && s.color.trim() ? `${s.color.trim()} paint` : null,
    s.scale && s.scale.trim() ? `${s.scale.trim()} scale` : null,
    s.series && s.series.trim() ? `${s.series.trim()} series` : null,
    s.card_type && s.card_type.trim() ? `${s.card_type.trim()} packaging` : null,
  ].filter(Boolean);
  return extras.length ? `${name} (${extras.join(', ')})` : name;
}

/**
 * The gallery-shot prompt. The picture must stay the collector's car — same body, paint, livery,
 * numbers, wheels and card art — only the scene changes: a dark reflective pedestal under a warm
 * spotlight, the way the mockup presents a carded Majorette with its pack standing behind it.
 */
export function buildRenderPrompt(s: RenderSubject): string {
  return [
    'Studio product photograph of the diecast model car in the reference photo, for a collector’s gallery.',
    `The car is a ${describeSubject(s)}.`,
    'Keep the car exactly as it is in the photo: the same body shape, paint colour, livery, decals, racing numbers, wheels and any visible packaging or card artwork. Do not redesign, recolour, relabel or add markings, and do not change the brand logos.',
    'Remove hands, fingers, table clutter and the original background.',
    'Present the car on a dark reflective display pedestal under a soft warm spotlight with a subtle rim light, shallow depth of field, dark gallery background.',
    'If the model is sealed in its blister pack, show the pack standing upright behind the car on the pedestal and the car itself in front.',
    'Photorealistic, sharp focus on the car, 4:3 framing, no added text, captions or watermarks.',
  ].join(' ');
}

/** The generateContent request body: the photo as the reference, image-only output. */
export function buildRequestBody(prompt: string, mimeType: string, base64: string) {
  return {
    contents: [
      {
        role: 'user',
        parts: [{ inline_data: { mime_type: mimeType, data: base64 } }, { text: prompt }],
      },
    ],
    generationConfig: {
      responseModalities: ['IMAGE'],
      imageConfig: { aspectRatio: '4:3' },
    },
  };
}

export interface ImagePart {
  mimeType: string;
  base64: string;
}

/** The first inline image in a generateContent answer, or null. Accepts both the camelCase the
 *  API answers with and the snake_case it accepts. */
export function parseImagePart(data: unknown): ImagePart | null {
  const candidates = (data as { candidates?: unknown[] })?.candidates;
  if (!Array.isArray(candidates)) return null;
  for (const c of candidates) {
    const parts = (c as { content?: { parts?: unknown[] } })?.content?.parts;
    if (!Array.isArray(parts)) continue;
    for (const p of parts) {
      const inline =
        (p as { inlineData?: { mimeType?: string; data?: string } }).inlineData ??
        (p as { inline_data?: { mime_type?: string; data?: string } }).inline_data;
      const mime =
        (inline as { mimeType?: string })?.mimeType ??
        (inline as { mime_type?: string })?.mime_type;
      const b64 = (inline as { data?: string })?.data;
      if (inline && typeof b64 === 'string' && b64.length > 0) {
        return { mimeType: typeof mime === 'string' && mime ? mime : 'image/png', base64: b64 };
      }
    }
  }
  return null;
}

/** Why an answer carried no image: the prompt-level block reason or the candidate's finish
 *  reason (IMAGE_SAFETY, PROHIBITED_CONTENT, RECITATION …), else a generic note. */
export function noImageReason(data: unknown): string {
  const block = (data as { promptFeedback?: { blockReason?: string } })?.promptFeedback
    ?.blockReason;
  if (block) return `blocked: ${block}`;
  const finish = (data as { candidates?: Array<{ finishReason?: string }> })?.candidates?.[0]
    ?.finishReason;
  if (finish && finish !== 'STOP') return `no image: ${finish}`;
  return 'no image in the answer';
}

export interface Usage {
  input_tokens: number;
  output_tokens: number;
}

export function readUsage(data: unknown): Usage {
  const u = (
    data as {
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
    }
  )?.usageMetadata;
  return {
    input_tokens: Math.max(0, Number(u?.promptTokenCount ?? 0) || 0),
    output_tokens: Math.max(0, Number(u?.candidatesTokenCount ?? 0) || 0),
  };
}

// ---------- cost metering ----------
// Per-MTok USD. Image output is billed as tokens (a Flash image ≈ 1290 tokens ≈ $0.039; a Pro
// 1K/2K image ≈ 1120 tokens ≈ $0.134). Unknown ids meter at the Flash rate, never at 0.
const PRICING: Record<string, { in: number; out: number }> = {
  'gemini-2.5-flash-image': { in: 0.3, out: 30 },
  // Nano Banana 2 — measured on staging 2026-12-16: 1,466 output tokens ≈ $0.09 a render
  'gemini-3.1-flash-image-preview': { in: 0.5, out: 60 },
  'gemini-3-pro-image-preview': { in: 2, out: 120 },
};
const FALLBACK_PRICE = { in: 0.3, out: 30 };

/** USD cost of one render, rounded to the 5 dp ai_render_jobs.cost_usd numeric(8,5) holds. */
export function estimateRenderCostUsd(
  inputTokens: number,
  outputTokens: number,
  model: string
): number {
  const p = PRICING[model] ?? FALLBACK_PRICE;
  const raw =
    (Math.max(0, inputTokens) / 1_000_000) * p.in + (Math.max(0, outputTokens) / 1_000_000) * p.out;
  return Math.round(raw * 1e5) / 1e5;
}

// ---------- cost guard ----------
/** How many finished renders one car may get in a rolling day, and how many attempts one
 *  collector may make across their garage. At ~$0.04 a render the worst day costs a collector's
 *  account under $3. */
export const RENDER_CAP_PER_ITEM_PER_DAY = 3;
export const RENDER_CAP_PER_USER_PER_DAY = 60;

export function renderCapReached(itemJobsToday: number, userJobsToday: number): boolean {
  return (
    itemJobsToday >= RENDER_CAP_PER_ITEM_PER_DAY || userJobsToday >= RENDER_CAP_PER_USER_PER_DAY
  );
}

// ---------- image dimensions (for the media row) ----------
/** Width/height from a PNG IHDR or the first JPEG SOF marker; null for anything else. */
export function imageDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (
    bytes.length > 24 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { width: dv.getUint32(16), height: dv.getUint32(20) };
  }
  if (bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) return null;
      const marker = bytes[i + 1];
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        i += 2;
        continue;
      }
      const len = dv.getUint16(i + 2);
      if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      ) {
        return { height: dv.getUint16(i + 5), width: dv.getUint16(i + 7) };
      }
      i += 2 + len;
    }
  }
  return null;
}

/** File extension for the stored object, from the model's mime type. */
export function extensionFor(mimeType: string): 'png' | 'jpg' | 'webp' {
  if (mimeType === 'image/jpeg') return 'jpg';
  if (mimeType === 'image/webp') return 'webp';
  return 'png';
}

// ---------- feature-flag kill switch (mirrors src/domain/flags/evaluate.ts and ai-scan/lib.ts) ----------
export interface FlagAudience {
  user_ids?: string[];
  plans?: string[];
  countries?: string[];
  percent?: number;
}
export interface FlagContext {
  userId?: string;
  plan?: string;
  countryCode?: string;
}

function stableBucket(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    hash = (hash << 5) - hash + input.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash) % 100;
}

/** `enabled` is the hard kill switch; audience only narrows an already-enabled flag. */
export function isFlagEnabled(
  flag: { enabled: boolean; audience?: FlagAudience | null } | null | undefined,
  ctx: FlagContext = {}
): boolean {
  if (!flag?.enabled) return false;
  const a = flag.audience ?? {};
  if (a.user_ids?.length && ctx.userId && a.user_ids.includes(ctx.userId)) return true;
  if (a.plans?.length && (!ctx.plan || !a.plans.includes(ctx.plan))) return false;
  if (a.countries?.length && (!ctx.countryCode || !a.countries.includes(ctx.countryCode)))
    return false;
  if (typeof a.percent === 'number') {
    if (!ctx.userId || stableBucket(ctx.userId) >= a.percent) return false;
  }
  return true;
}

// ---------- providers ----------
// Gemini is the default; fal.ai (FLUX.1 Kontext [pro]) is the comparison Sreejith asked for on
// 2026-12-16 ("Let's try fal.ai?"). The `IMAGE_PROVIDER` secret picks one; everything after the
// picture comes back (storage, media row, metering, events) is shared.
export type ImageProvider = 'gemini' | 'fal';

export function resolveProvider(value: string | undefined | null): ImageProvider {
  return (value ?? '').trim().toLowerCase() === 'fal' ? 'fal' : 'gemini';
}

/** fal's image-editing Kontext endpoint; `FAL_MODEL` may point at `fal-ai/flux-pro/kontext/max`. */
export const FAL_DEFAULT_MODEL = 'fal-ai/flux-pro/kontext';

/** The synchronous fal.run request body: the photo as a data URI reference, one 4:3 JPEG back. */
export function buildFalRequestBody(prompt: string, imageDataUri: string) {
  return {
    prompt,
    image_url: imageDataUri,
    aspect_ratio: '4:3',
    guidance_scale: 3.5,
    num_images: 1,
    output_format: 'jpeg',
    safety_tolerance: '2',
  };
}

export interface FalImage {
  url: string;
  width: number | null;
  height: number | null;
  contentType: string;
}

/** The first image of a fal answer (`{ images: [{ url, width, height, content_type }] }`), or null. */
export function parseFalImage(data: unknown): FalImage | null {
  const images = (data as { images?: unknown[] })?.images;
  if (!Array.isArray(images) || images.length === 0) return null;
  const first = images[0] as {
    url?: unknown;
    width?: unknown;
    height?: unknown;
    content_type?: unknown;
  };
  if (typeof first?.url !== 'string' || !first.url) return null;
  return {
    url: first.url,
    width: typeof first.width === 'number' ? first.width : null,
    height: typeof first.height === 'number' ? first.height : null,
    contentType:
      typeof first.content_type === 'string' && first.content_type
        ? first.content_type
        : 'image/jpeg',
  };
}

/** Why a fal answer carried no image: its `detail` (validation / safety), else a generic note. */
export function falNoImageReason(data: unknown): string {
  const detail = (data as { detail?: unknown })?.detail;
  if (typeof detail === 'string' && detail) return `fal: ${detail.slice(0, 200)}`;
  if (Array.isArray(detail) && detail.length) return `fal: ${JSON.stringify(detail).slice(0, 200)}`;
  const nsfw = (data as { has_nsfw_concepts?: unknown })?.has_nsfw_concepts;
  if (Array.isArray(nsfw) && nsfw.some(Boolean)) return 'fal: flagged by the safety checker';
  return 'fal: no image in the answer';
}

// Flat per-image USD on fal (no token metering); unknown ids meter at the Kontext [pro] rate.
const FAL_PRICING: Record<string, number> = {
  'fal-ai/flux-pro/kontext': 0.04,
  'fal-ai/flux-pro/kontext/max': 0.08,
};

export function estimateFalCostUsd(model: string): number {
  return FAL_PRICING[model] ?? 0.04;
}

/**
 * Which providers to try, in order (D-117, Sreejith 2026-12-16: "keep fal as a backup — if Nano
 * Banana fails or if someone tries multiple times"). `IMAGE_PROVIDER` pins one for comparisons;
 * otherwise a car's first render of the day goes to Gemini and falls back to fal, and a repeat on
 * the same car goes to the cheap fal first and falls back to Gemini. Only providers with a key.
 */
export function providerPlan(opts: {
  override?: string | null;
  hasGemini: boolean;
  hasFal: boolean;
  priorRendersToday: number;
}): ImageProvider[] {
  const pinned = (opts.override ?? '').trim().toLowerCase();
  if (pinned === 'fal' || pinned === 'gemini') return [pinned];
  const order: ImageProvider[] = opts.priorRendersToday > 0 ? ['fal', 'gemini'] : ['gemini', 'fal'];
  return order.filter((p) => (p === 'gemini' ? opts.hasGemini : opts.hasFal));
}
