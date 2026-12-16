// Diecast Crew — ai-enhance Edge Function (F-03b, MV-S11-06, D-116 / D-117): the AI gallery shot.
//
// Deploy:  supabase functions deploy ai-enhance
// Secrets (set once):
//   supabase secrets set GEMINI_API_KEY=AIza...            # Google AI Studio key (primary provider)
//   supabase secrets set FAL_KEY=...                       # fal.ai key: the backup provider
//   supabase secrets set GEMINI_IMAGE_MODEL=gemini-3-pro-image-preview       # optional model switch
//   supabase secrets set FAL_MODEL=fal-ai/flux-pro/kontext/max                # optional fal model
//   supabase secrets set IMAGE_PROVIDER=fal                # optional: pin one provider (comparisons)
//   SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY are injected by the platform.
//
// Flow: verify the caller's JWT -> `ai_enhance` kill switch -> the item must be the caller's and
// the photo one of its own `item` media rows -> cost guard (3 finished renders per car per day,
// 60 attempts per collector) -> download the photo from the private bucket -> providers in order
// (a car's first render of the day: Gemini Nano Banana 2, fal as the backup; a repeat on the same
// car: fal first, Gemini as the backup; each with one retry on 5xx / empty answer) -> store the
// picture as `<uid>/<item>/renders/<media>.<ext>` in `item-media` with a media row of kind
// `item_render` -> meter the job into ai_render_jobs (its trigger logs render.completed /
// render.failed) -> return the media id. Nothing here touches the collector's own photos.

import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { z } from 'https://esm.sh/zod@3.23.8';
import {
  DEFAULT_MODEL,
  FAL_DEFAULT_MODEL,
  PROMPT_VERSION,
  buildFalRequestBody,
  buildRenderPrompt,
  buildRequestBody,
  estimateFalCostUsd,
  estimateRenderCostUsd,
  extensionFor,
  falNoImageReason,
  imageDimensions,
  isFlagEnabled,
  noImageReason,
  parseFalImage,
  parseImagePart,
  providerPlan,
  readUsage,
  renderCapReached,
  type ImageProvider,
  type Usage,
} from './lib.ts';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });

const BUCKET = 'item-media';

// D-013: validate the Edge body.
const BodySchema = z.object({
  item_id: z.string().uuid(),
  // one of the item's own photos; the first one when omitted
  media_id: z.string().uuid().optional(),
});

interface Picture {
  bytes: Uint8Array;
  mimeType: string;
}

interface Attempt {
  provider: ImageProvider;
  model: string;
  picture: Picture | null;
  usage: Usage;
  error: string;
}

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  if (req.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);

  const SUPABASE_URL = Deno.env.get('SUPABASE_URL');
  const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY');
  const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const GEMINI_KEY = Deno.env.get('GEMINI_API_KEY');
  const FAL_KEY = Deno.env.get('FAL_KEY');
  const OVERRIDE = Deno.env.get('IMAGE_PROVIDER');
  const GEMINI_MODEL = Deno.env.get('GEMINI_IMAGE_MODEL') || DEFAULT_MODEL;
  const FAL_MODEL = Deno.env.get('FAL_MODEL') || FAL_DEFAULT_MODEL;
  if (!SUPABASE_URL || !ANON_KEY || !SERVICE_KEY)
    return json({ error: 'Server is misconfigured (missing Supabase env).' }, 500);
  if (!GEMINI_KEY && !FAL_KEY)
    return json({ error: 'Server is missing GEMINI_API_KEY (and FAL_KEY).' }, 500);

  // ---------- 1. auth ----------
  const authHeader = req.headers.get('Authorization') ?? '';
  if (!authHeader.toLowerCase().startsWith('bearer '))
    return json({ error: 'Not signed in.' }, 401);
  const userClient: SupabaseClient = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userData, error: userErr } = await userClient.auth.getUser();
  const user = userData?.user;
  if (userErr || !user) return json({ error: 'Not signed in.' }, 401);

  // service-role client for flag / item / media / job reads+writes (never exposed to the browser)
  const admin: SupabaseClient = createClient(SUPABASE_URL, SERVICE_KEY, {
    auth: { persistSession: false },
  });

  // ---------- 2. body ----------
  let body: z.infer<typeof BodySchema>;
  try {
    body = BodySchema.parse(await req.json());
  } catch {
    return json({ error: 'Invalid request body.' }, 400);
  }

  // ---------- 3. kill switch (D-018) ----------
  const { data: profile } = await admin
    .from('profiles')
    .select('plan')
    .eq('id', user.id)
    .maybeSingle();
  const { data: flag } = await admin
    .from('feature_flags')
    .select('enabled, audience')
    .eq('key', 'ai_enhance')
    .maybeSingle();
  if (!isFlagEnabled(flag, { userId: user.id, plan: profile?.plan })) {
    return json(
      {
        error: 'AI gallery shots are switched off right now.',
        code: 'feature_disabled',
        flag: 'ai_enhance',
      },
      503
    );
  }

  // ---------- 4. the item and its photo must be the caller's ----------
  const { data: item } = await admin
    .from('collection_items')
    .select('id, owner_id, deleted_at, brand, model, variant, series, scale, color, card_type')
    .eq('id', body.item_id)
    .maybeSingle();
  if (!item || item.owner_id !== user.id || item.deleted_at)
    return json({ error: 'Car not found.' }, 404);

  let mediaQuery = admin
    .from('media')
    .select('id, bucket, path')
    .eq('owner_id', user.id)
    .eq('kind', 'item')
    .eq('entity_id', item.id)
    .eq('status', 'ready')
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true })
    .limit(1);
  if (body.media_id) mediaQuery = mediaQuery.eq('id', body.media_id);
  const { data: mediaRows } = await mediaQuery;
  const source = mediaRows?.[0];
  if (!source) return json({ error: 'This car has no photo to work from.' }, 404);

  // ---------- 5. cost guard ----------
  // Per car: finished renders only, so a run of provider failures (a 429 while billing was still
  // off, found on staging 2026-12-16) never locks the car out for a day. Per collector: every
  // attempt, which is the abuse guard.
  const dayAgo = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const [{ count: itemJobs }, { count: userJobs }] = await Promise.all([
    admin
      .from('ai_render_jobs')
      .select('id', { count: 'exact', head: true })
      .eq('item_id', item.id)
      .eq('status', 'done')
      .gte('created_at', dayAgo),
    admin
      .from('ai_render_jobs')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .gte('created_at', dayAgo),
  ]);
  if (renderCapReached(itemJobs ?? 0, userJobs ?? 0)) {
    return json(
      { error: 'This car has been enhanced enough for today.', code: 'render_limit' },
      429
    );
  }
  const plan = providerPlan({
    override: OVERRIDE,
    hasGemini: !!GEMINI_KEY,
    hasFal: !!FAL_KEY,
    priorRendersToday: itemJobs ?? 0,
  });
  if (plan.length === 0) return json({ error: 'Server has no image provider configured.' }, 500);

  // ---------- 6. the photo, server-side ----------
  const { data: blob, error: dlErr } = await admin.storage
    .from(source.bucket)
    .download(source.path);
  if (dlErr || !blob) return json({ error: 'Could not read the photo from storage.' }, 502);
  const base64 = encodeBase64(new Uint8Array(await blob.arrayBuffer()));
  const mediaType = blob.type || 'image/jpeg';

  // best-effort: the asked-for event (D-009); completed/failed come from the job row's trigger
  await admin
    .from('domain_events')
    .insert({
      actor_id: user.id,
      type: 'render.requested',
      entity: 'item',
      entity_id: item.id,
      payload: { media_id: source.id, plan },
    })
    .then(
      () => undefined,
      () => undefined
    );

  // ---------- 7. the gallery shot: providers in order, one retry each on a 5xx / empty answer ----------
  const prompt = buildRenderPrompt(item);
  const started = Date.now();

  async function renderWith(provider: ImageProvider): Promise<Attempt> {
    const model = provider === 'fal' ? FAL_MODEL : GEMINI_MODEL;
    const out: Attempt = {
      provider,
      model,
      picture: null,
      usage: { input_tokens: 0, output_tokens: 0 },
      error: '',
    };
    for (let attempt = 0; attempt < 2 && out.picture === null; attempt++) {
      try {
        if (provider === 'fal') {
          const res = await fetch(`https://fal.run/${model}`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', Authorization: `Key ${FAL_KEY}` },
            body: JSON.stringify(buildFalRequestBody(prompt, `data:${mediaType};base64,${base64}`)),
          });
          if (!res.ok) {
            out.error = `image request failed (${res.status}): ${(await res.text()).slice(0, 300)}`;
            if (res.status < 500 && res.status !== 429) break;
            continue;
          }
          const data = await res.json();
          const img = parseFalImage(data);
          if (!img) {
            out.error = falNoImageReason(data);
            break;
          }
          const dl = await fetch(img.url);
          if (!dl.ok) {
            out.error = `fal image download failed (${dl.status})`;
            continue;
          }
          out.picture = {
            bytes: new Uint8Array(await dl.arrayBuffer()),
            mimeType: dl.headers.get('content-type')?.split(';')[0] || img.contentType,
          };
        } else {
          const res = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
            {
              method: 'POST',
              headers: { 'content-type': 'application/json', 'x-goog-api-key': GEMINI_KEY! },
              body: JSON.stringify(buildRequestBody(prompt, mediaType, base64)),
            }
          );
          if (!res.ok) {
            out.error = `image request failed (${res.status}): ${(await res.text()).slice(0, 300)}`;
            if (res.status < 500 && res.status !== 429) break; // a 4xx will not get better on retry
            continue;
          }
          const data = await res.json();
          out.usage = readUsage(data);
          const image = parseImagePart(data);
          if (image === null) {
            out.error = noImageReason(data);
            if (out.error.startsWith('blocked')) break;
            continue;
          }
          out.picture = { bytes: decodeBase64(image.base64), mimeType: image.mimeType };
        }
      } catch (err) {
        out.error = err instanceof Error ? err.message : String(err);
      }
    }
    return out;
  }

  const errors: string[] = [];
  let result: Attempt | null = null;
  for (const provider of plan) {
    const attempt = await renderWith(provider);
    if (attempt.picture) {
      result = attempt;
      break;
    }
    errors.push(`${provider}: ${attempt.error}`);
    result = attempt; // the last one tried is what the failed job row names
  }
  const latency_ms = Date.now() - started;
  const final = result!;
  const cost_usd =
    final.provider === 'fal'
      ? final.picture
        ? estimateFalCostUsd(final.model)
        : 0
      : estimateRenderCostUsd(final.usage.input_tokens, final.usage.output_tokens, final.model);

  const meter = {
    user_id: user.id,
    item_id: item.id,
    source_media_id: source.id,
    provider: final.provider,
    model: final.model,
    prompt_version: PROMPT_VERSION,
    input_tokens: final.usage.input_tokens,
    output_tokens: final.usage.output_tokens,
    cost_usd,
    latency_ms,
  };

  if (!final.picture) {
    const detail = errors.join(' | ').slice(0, 500);
    await admin.from('ai_render_jobs').insert({ ...meter, status: 'failed', error: detail });
    // `detail` is the providers' own reasons (a 429 from Gemini, an exhausted fal balance…); the
    // app shows it outside production so a failing render is diagnosable from the screen.
    return json(
      {
        error: 'The gallery shot could not be made. Please try again later.',
        detail: detail.slice(0, 300),
      },
      502
    );
  }

  // ---------- 8. store it: object + media row ----------
  const { bytes, mimeType } = final.picture;
  const ext = extensionFor(mimeType);
  const mediaId = crypto.randomUUID();
  const path = `${user.id}/${item.id}/renders/${mediaId}.${ext}`;
  const { error: upErr } = await admin.storage
    .from(BUCKET)
    .upload(path, bytes, { contentType: mimeType, upsert: false });
  if (upErr) {
    await admin.from('ai_render_jobs').insert({
      ...meter,
      status: 'failed',
      error: `upload failed: ${upErr.message}`.slice(0, 500),
    });
    return json({ error: 'The gallery shot could not be saved. Please try again later.' }, 502);
  }
  const dims = imageDimensions(bytes);
  const { error: rowErr } = await admin.from('media').insert({
    id: mediaId,
    owner_id: user.id,
    kind: 'item_render',
    entity_id: item.id,
    bucket: BUCKET,
    path,
    width: dims?.width ?? null,
    height: dims?.height ?? null,
    bytes: bytes.byteLength,
    sort_order: 0,
    status: 'ready',
  });
  if (rowErr) {
    await admin.storage.from(BUCKET).remove([path]);
    await admin.from('ai_render_jobs').insert({
      ...meter,
      status: 'failed',
      error: `media row failed: ${rowErr.message}`.slice(0, 500),
    });
    return json({ error: 'The gallery shot could not be saved. Please try again later.' }, 502);
  }

  // ---------- 9. meter ----------
  // A fallback that worked still records what the first provider said, so the admin list shows
  // why Gemini (or fal) was skipped that time.
  const { data: job } = await admin
    .from('ai_render_jobs')
    .insert({
      ...meter,
      status: 'done',
      output_media_id: mediaId,
      error: errors.length ? `fell back after — ${errors.join(' | ')}`.slice(0, 500) : null,
    })
    .select('id')
    .maybeSingle();

  return json({
    media_id: mediaId,
    job_id: job?.id ?? null,
    provider: final.provider,
    model: final.model,
    cost_usd,
  });
});

// Chunked base64 so a multi-MB photo never blows the call-stack of btoa(String.fromCharCode(...all)).
function encodeBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function decodeBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}
