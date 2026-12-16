// Deno unit tests for the ai-enhance pure helpers (MV-S11-06). Offline — no network, no Supabase.
// Run: npx -y deno@2.2.3 test supabase/functions/ai-enhance/lib.test.ts
import {
  assertEquals,
  assert,
  assertStringIncludes,
} from 'https://deno.land/std@0.224.0/assert/mod.ts';
import {
  buildRenderPrompt,
  buildRequestBody,
  describeSubject,
  estimateRenderCostUsd,
  extensionFor,
  imageDimensions,
  isFlagEnabled,
  noImageReason,
  parseImagePart,
  readUsage,
  renderCapReached,
  RENDER_CAP_PER_ITEM_PER_DAY,
  RENDER_CAP_PER_USER_PER_DAY,
  resolveProvider,
  buildFalRequestBody,
  parseFalImage,
  falNoImageReason,
  estimateFalCostUsd,
  providerPlan,
} from './lib.ts';

Deno.test('describeSubject: names the car from whatever fields exist', () => {
  assertEquals(
    describeSubject({
      brand: 'Majorette',
      model: 'Ford Mustang GT',
      variant: 'Racing Cars #54',
      scale: '1:64',
      card_type: 'blister',
    }),
    'Majorette Ford Mustang GT Racing Cars #54 (1:64 scale, blister packaging)'
  );
  assertEquals(describeSubject({ brand: 'Tomica', model: null, variant: '  ' }), 'Tomica');
});

Deno.test('buildRenderPrompt: keeps the car, changes only the scene', () => {
  const p = buildRenderPrompt({ brand: 'Majorette', model: 'Nissan Cefiro A31' });
  assertStringIncludes(p, 'Majorette Nissan Cefiro A31');
  assertStringIncludes(p, 'Keep the car exactly as it is');
  assertStringIncludes(p, 'pedestal');
  assertStringIncludes(p, 'no added text');
});

Deno.test('buildRequestBody: reference photo + prompt, image-only answer, 4:3', () => {
  const body = buildRequestBody('do it', 'image/jpeg', 'AAAA');
  assertEquals(body.contents[0].parts[0], {
    inline_data: { mime_type: 'image/jpeg', data: 'AAAA' },
  });
  assertEquals(body.contents[0].parts[1], { text: 'do it' });
  assertEquals(body.generationConfig.responseModalities, ['IMAGE']);
  assertEquals(body.generationConfig.imageConfig.aspectRatio, '4:3');
});

Deno.test(
  'parseImagePart: finds the inline image (camelCase and snake_case), skips text parts',
  () => {
    const camel = {
      candidates: [
        {
          content: {
            parts: [
              { text: 'here you go' },
              { inlineData: { mimeType: 'image/png', data: 'iVBOR' } },
            ],
          },
        },
      ],
    };
    assertEquals(parseImagePart(camel), { mimeType: 'image/png', base64: 'iVBOR' });
    const snake = {
      candidates: [
        { content: { parts: [{ inline_data: { mime_type: 'image/jpeg', data: '/9j/' } }] } },
      ],
    };
    assertEquals(parseImagePart(snake), { mimeType: 'image/jpeg', base64: '/9j/' });
    assertEquals(
      parseImagePart({ candidates: [{ content: { parts: [{ text: 'sorry' }] } }] }),
      null
    );
    assertEquals(parseImagePart({}), null);
    assertEquals(parseImagePart(null), null);
  }
);

Deno.test('noImageReason: names the block / finish reason', () => {
  assertEquals(
    noImageReason({ promptFeedback: { blockReason: 'PROHIBITED_CONTENT' } }),
    'blocked: PROHIBITED_CONTENT'
  );
  assertEquals(
    noImageReason({ candidates: [{ finishReason: 'IMAGE_SAFETY' }] }),
    'no image: IMAGE_SAFETY'
  );
  assertEquals(noImageReason({ candidates: [{ finishReason: 'STOP' }] }), 'no image in the answer');
});

Deno.test('readUsage: tolerant of a missing usage block', () => {
  assertEquals(
    readUsage({ usageMetadata: { promptTokenCount: 300, candidatesTokenCount: 1290 } }),
    {
      input_tokens: 300,
      output_tokens: 1290,
    }
  );
  assertEquals(readUsage({}), { input_tokens: 0, output_tokens: 0 });
});

Deno.test(
  'estimateRenderCostUsd: a Flash image is about four cents; unknown ids never meter at 0',
  () => {
    assertEquals(estimateRenderCostUsd(300, 1290, 'gemini-2.5-flash-image'), 0.03879);
    assertEquals(estimateRenderCostUsd(300, 1120, 'gemini-3-pro-image-preview'), 0.135);
    assert(estimateRenderCostUsd(300, 1290, 'gemini-something-new') > 0.03);
    assertEquals(estimateRenderCostUsd(-5, -5, 'gemini-2.5-flash-image'), 0);
  }
);

Deno.test('renderCapReached: per item and per collector', () => {
  assertEquals(renderCapReached(0, 0), false);
  assertEquals(renderCapReached(RENDER_CAP_PER_ITEM_PER_DAY - 1, 0), false);
  assertEquals(renderCapReached(RENDER_CAP_PER_ITEM_PER_DAY, 0), true);
  assertEquals(renderCapReached(0, RENDER_CAP_PER_USER_PER_DAY), true);
});

Deno.test('imageDimensions: PNG IHDR, JPEG SOF0, anything else null', () => {
  const png = new Uint8Array(32);
  png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(png.buffer).setUint32(16, 1024);
  new DataView(png.buffer).setUint32(20, 768);
  assertEquals(imageDimensions(png), { width: 1024, height: 768 });

  // SOI, APP0 (len 16), SOF0 (len 17): precision, height 300, width 400
  const jpg = new Uint8Array([
    0xff,
    0xd8,
    0xff,
    0xe0,
    0x00,
    0x10,
    ...new Array(14).fill(0),
    0xff,
    0xc0,
    0x00,
    0x11,
    0x08,
    0x01,
    0x2c,
    0x01,
    0x90,
    0x03,
    ...new Array(10).fill(0),
  ]);
  assertEquals(imageDimensions(jpg), { width: 400, height: 300 });
  assertEquals(imageDimensions(new Uint8Array([1, 2, 3])), null);
});

Deno.test('extensionFor: png unless the model says jpeg/webp', () => {
  assertEquals(extensionFor('image/png'), 'png');
  assertEquals(extensionFor('image/jpeg'), 'jpg');
  assertEquals(extensionFor('image/webp'), 'webp');
  assertEquals(extensionFor(''), 'png');
});

Deno.test('isFlagEnabled: enabled is the kill switch, audience narrows', () => {
  assertEquals(isFlagEnabled({ enabled: false }, { userId: 'u1' }), false);
  assertEquals(isFlagEnabled({ enabled: true }, {}), true);
  assertEquals(
    isFlagEnabled({ enabled: true, audience: { plans: ['pro'] } }, { plan: 'free' }),
    false
  );
  assertEquals(
    isFlagEnabled({ enabled: true, audience: { user_ids: ['u1'] } }, { userId: 'u1' }),
    true
  );
});

Deno.test('resolveProvider: fal only when asked for, gemini otherwise', () => {
  assertEquals(resolveProvider('fal'), 'fal');
  assertEquals(resolveProvider(' FAL '), 'fal');
  assertEquals(resolveProvider('gemini'), 'gemini');
  assertEquals(resolveProvider(undefined), 'gemini');
  assertEquals(resolveProvider(''), 'gemini');
});

Deno.test('buildFalRequestBody: prompt + data-URI reference, one 4:3 jpeg', () => {
  const body = buildFalRequestBody('do it', 'data:image/jpeg;base64,AAAA');
  assertEquals(body.prompt, 'do it');
  assertEquals(body.image_url, 'data:image/jpeg;base64,AAAA');
  assertEquals(body.aspect_ratio, '4:3');
  assertEquals(body.num_images, 1);
  assertEquals(body.output_format, 'jpeg');
});

Deno.test('parseFalImage: first image with its size and type, null without', () => {
  assertEquals(
    parseFalImage({
      images: [{ url: 'https://x/y.jpg', width: 1184, height: 880, content_type: 'image/jpeg' }],
    }),
    { url: 'https://x/y.jpg', width: 1184, height: 880, contentType: 'image/jpeg' }
  );
  assertEquals(parseFalImage({ images: [{ url: 'https://x/y' }] })?.contentType, 'image/jpeg');
  assertEquals(parseFalImage({ images: [] }), null);
  assertEquals(parseFalImage({ detail: 'nope' }), null);
  assertEquals(parseFalImage(null), null);
});

Deno.test('falNoImageReason: detail, safety flag, generic', () => {
  assertEquals(falNoImageReason({ detail: 'Unprocessable image' }), 'fal: Unprocessable image');
  assertEquals(
    falNoImageReason({ images: [], has_nsfw_concepts: [true] }),
    'fal: flagged by the safety checker'
  );
  assertEquals(falNoImageReason({}), 'fal: no image in the answer');
});

Deno.test('estimateFalCostUsd: flat per image, pro rate for unknown ids', () => {
  assertEquals(estimateFalCostUsd('fal-ai/flux-pro/kontext'), 0.04);
  assertEquals(estimateFalCostUsd('fal-ai/flux-pro/kontext/max'), 0.08);
  assertEquals(estimateFalCostUsd('fal-ai/something-new'), 0.04);
});

Deno.test('estimateRenderCostUsd: Nano Banana 2 meters at its own rate', () => {
  assertEquals(estimateRenderCostUsd(459, 1466, 'gemini-3.1-flash-image-preview'), 0.08819);
});

Deno.test(
  'providerPlan: Gemini first with fal as the backup; repeats go cheap first; pins win',
  () => {
    const both = { hasGemini: true, hasFal: true };
    assertEquals(providerPlan({ ...both, priorRendersToday: 0 }), ['gemini', 'fal']);
    assertEquals(providerPlan({ ...both, priorRendersToday: 1 }), ['fal', 'gemini']);
    assertEquals(providerPlan({ ...both, priorRendersToday: 0, override: 'fal' }), ['fal']);
    assertEquals(providerPlan({ ...both, priorRendersToday: 2, override: 'gemini' }), ['gemini']);
    assertEquals(providerPlan({ hasGemini: true, hasFal: false, priorRendersToday: 3 }), [
      'gemini',
    ]);
    assertEquals(providerPlan({ hasGemini: false, hasFal: true, priorRendersToday: 0 }), ['fal']);
    assertEquals(providerPlan({ hasGemini: false, hasFal: false, priorRendersToday: 0 }), []);
  }
);
