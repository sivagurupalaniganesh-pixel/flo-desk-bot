// WP5 voice out: synth(), the ElevenLabs and Grok voices, and the clip cache.
// No network: every fetch is faked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { synth, cacheKey, clampRate, elevenlabs, xaiTts, PCM_TYPE } from '../server/voice/index.js';

const TEXT = 'You have two new orders from Amazon.';
const EL = { ELEVENLABS_API_KEY: 'el-secret-key', ELEVENLABS_VOICE_ID: 'voice42' };
const XAI = { XAI_API_KEY: 'xai-secret-key' };
const BOTH = { ...EL, ...XAI };
const EL_URL = 'https://api.elevenlabs.io/v1/text-to-speech/voice42/stream?output_format=pcm_24000';
const XAI_URL = 'https://api.x.ai/v1/tts';

const pcm = (...bytes) => new Response(new Uint8Array(bytes));
const status = code => new Response('{"detail":"no"}', { status: code });
const bytes = async stream => [...new Uint8Array(await new Response(stream).arrayBuffer())];
const tick = () => new Promise(resolve => setImmediate(resolve));

// A fetch that records every call and answers with answer(url, init).
function fakeFetch(answer = () => pcm(1, 2, 3, 4)) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init, headers: new Headers(init.headers), json: JSON.parse(init.body) });
    return answer(String(url), init);
  };
  fetch.calls = calls;
  return fetch;
}

// Headers at once, but the first byte never comes.
const silent = (onCancel = () => {}) =>
  new Response(new ReadableStream({ pull: () => new Promise(() => {}), cancel: onCancel }));

test('ElevenLabs: exact URL, xi-api-key header and JSON body', async () => {
  const fetch = fakeFetch();
  const caller = new AbortController();
  const r = await synth({ text: TEXT, prefer: 'elevenlabs', rate: 1.1, env: EL, fetch, signal: caller.signal });
  assert.equal(r.ok, true);
  assert.equal(r.provider, 'elevenlabs');
  assert.equal(r.cached, false);
  assert.equal(r.chars, TEXT.length);
  assert.ok(r.body instanceof ReadableStream);
  assert.deepEqual(await bytes(r.body), [1, 2, 3, 4]);

  assert.equal(fetch.calls.length, 1);
  const [call] = fetch.calls;
  assert.equal(call.url, EL_URL);
  assert.equal(call.init.method, 'POST');
  assert.equal(call.headers.get('xi-api-key'), 'el-secret-key');
  assert.equal(call.headers.get('content-type'), 'application/json');
  assert.equal(call.headers.get('authorization'), null);
  assert.deepEqual(call.json, {
    text: TEXT,
    model_id: 'eleven_flash_v2_5',
    language_code: 'en',
    voice_settings: { stability: 0.45, similarity_boost: 0.8, style: 0.2, speed: 1.1, use_speaker_boost: true },
  });
  // the caller's signal reaches the request
  assert.equal(call.init.signal.aborted, false);
  caller.abort();
  assert.equal(call.init.signal.aborted, true);
});

test('ElevenLabs: base URL and model come from env', async () => {
  const fetch = fakeFetch();
  const env = { ...EL, ELEVENLABS_BASE_URL: 'http://127.0.0.1:8782/', ELEVENLABS_MODEL: 'eleven_turbo_v2_5' };
  await synth({ text: TEXT, prefer: 'elevenlabs', env, fetch });
  assert.equal(fetch.calls[0].url, 'http://127.0.0.1:8782/v1/text-to-speech/voice42/stream?output_format=pcm_24000');
  assert.equal(fetch.calls[0].json.model_id, 'eleven_turbo_v2_5');
  assert.equal(fetch.calls[0].json.voice_settings.speed, 1);
});

test('Grok voice: exact JSON body and Bearer header', async () => {
  const fetch = fakeFetch();
  const r = await synth({ text: TEXT, prefer: 'xai', env: XAI, fetch });
  assert.equal(r.ok, true);
  assert.equal(r.provider, 'xai');
  assert.deepEqual(await bytes(r.body), [1, 2, 3, 4]);
  const [call] = fetch.calls;
  assert.equal(call.url, XAI_URL);
  assert.equal(call.init.method, 'POST');
  assert.equal(call.headers.get('authorization'), 'Bearer xai-secret-key');
  assert.equal(call.headers.get('content-type'), 'application/json');
  assert.equal(call.headers.get('xi-api-key'), null);
  assert.deepEqual(call.json, {
    text: TEXT,
    voice_id: 'naksh',
    language: 'en',
    output_format: { codec: 'pcm', sample_rate: 24000 },
    speed: 1,
  });
});

test('Grok voice: XAI_VOICE and XAI_BASE_URL come from env', async () => {
  const fetch = fakeFetch();
  await synth({ text: TEXT, prefer: 'xai', env: { ...XAI, XAI_VOICE: 'eve', XAI_BASE_URL: 'http://127.0.0.1:8782' }, fetch });
  assert.equal(fetch.calls[0].url, 'http://127.0.0.1:8782/v1/tts');
  assert.equal(fetch.calls[0].json.voice_id, 'eve');
});

test('rate defaults to 1 and is clamped to 0.7–1.3', async () => {
  assert.equal(clampRate(undefined), 1);
  assert.equal(clampRate(null), 1);
  assert.equal(clampRate('fast'), 1);
  assert.equal(clampRate(0.2), 0.7);
  assert.equal(clampRate(9), 1.3);
  assert.equal(clampRate('1.2'), 1.2);
  const fetch = fakeFetch();
  await synth({ text: TEXT, prefer: 'xai', rate: 2, env: XAI, fetch });
  await synth({ text: TEXT, prefer: 'elevenlabs', rate: 0.1, env: EL, fetch });
  assert.equal(fetch.calls[0].json.speed, 1.3);
  assert.equal(fetch.calls[1].json.voice_settings.speed, 0.7);
  await synth({ text: TEXT, prefer: 'elevenlabs', rate: 1.3, env: EL, fetch });
  assert.equal(fetch.calls[2].json.voice_settings.speed, 1.2, "ElevenLabs' own top speed");
});

test('the preferred voice goes first; auto means ElevenLabs first', async () => {
  for (const [prefer, url] of [['elevenlabs', EL_URL], ['xai', XAI_URL], ['auto', EL_URL], [undefined, EL_URL]]) {
    const fetch = fakeFetch();
    const r = await synth({ text: TEXT, prefer, env: BOTH, fetch });
    assert.equal(r.ok, true);
    assert.deepEqual(fetch.calls.map(c => c.url), [url], String(prefer));
  }
});

test('a provider_error falls back to the other voice', async () => {
  const fetch = fakeFetch(url => (url === EL_URL ? status(500) : pcm(7, 7)));
  const r = await synth({ text: TEXT, prefer: 'elevenlabs', env: BOTH, fetch });
  assert.equal(r.ok, true);
  assert.equal(r.provider, 'xai');
  assert.deepEqual(await bytes(r.body), [7, 7]);
  assert.deepEqual(fetch.calls.map(c => c.url), [EL_URL, XAI_URL]);

  const back = fakeFetch(url => (url === XAI_URL ? Promise.reject(new TypeError('network down')) : pcm(8)));
  const r2 = await synth({ text: TEXT, prefer: 'xai', env: BOTH, fetch: back });
  assert.equal(r2.provider, 'elevenlabs');
  assert.deepEqual(await bytes(r2.body), [8]);
  assert.deepEqual(back.calls.map(c => c.url), [XAI_URL, EL_URL]);
});

test('only voices with keys are tried', async () => {
  const fetch = fakeFetch();
  const r = await synth({ text: TEXT, prefer: 'elevenlabs', env: XAI, fetch });
  assert.equal(r.provider, 'xai');
  assert.deepEqual(fetch.calls.map(c => c.url), [XAI_URL]);
  // ElevenLabs needs both its key and a voice id
  const noVoice = fakeFetch();
  await synth({ text: TEXT, prefer: 'elevenlabs', env: { ELEVENLABS_API_KEY: 'k', ...XAI }, fetch: noVoice });
  assert.deepEqual(noVoice.calls.map(c => c.url), [XAI_URL]);
});

test('provider_error when every voice fails', async () => {
  const one = fakeFetch(() => status(503));
  assert.deepEqual(await synth({ text: TEXT, prefer: 'xai', env: XAI, fetch: one }), { ok: false, code: 'provider_error' });
  const two = fakeFetch(() => status(401));
  assert.deepEqual(await synth({ text: TEXT, prefer: 'xai', env: BOTH, fetch: two }), { ok: false, code: 'provider_error' });
  assert.equal(two.calls.length, 2);
  // a 200 that carries no audio at all
  const empty = fakeFetch(() => new Response(new Uint8Array(0)));
  assert.deepEqual(await synth({ text: TEXT, prefer: 'xai', env: XAI, fetch: empty }), { ok: false, code: 'provider_error' });
  // the provider functions throw only {code, status}
  await assert.rejects(xaiTts({ text: TEXT, env: XAI, fetch: one }), e => {
    assert.deepEqual(e, { code: 'provider_error', status: 503 });
    return true;
  });
});

test('not_configured without keys, with "none" or empty values, and for prefer browser', async () => {
  const fetch = fakeFetch();
  const envs = [
    {},
    { ELEVENLABS_API_KEY: 'none', ELEVENLABS_VOICE_ID: 'voice42', XAI_API_KEY: '' },
    { ELEVENLABS_API_KEY: 'k', ELEVENLABS_VOICE_ID: 'none', XAI_API_KEY: 'none' },
  ];
  for (const env of envs) {
    for (const prefer of ['elevenlabs', 'xai', 'browser']) {
      assert.deepEqual(await synth({ text: TEXT, prefer, env, fetch }), { ok: false, code: 'not_configured' });
    }
  }
  // browser means no server voice, even when keys are set
  assert.deepEqual(await synth({ text: TEXT, prefer: 'browser', env: BOTH, fetch }), { ok: false, code: 'not_configured' });
  assert.deepEqual(await synth(), { ok: false, code: 'not_configured' });
  assert.equal(fetch.calls.length, 0);
  await assert.rejects(elevenlabs({ text: TEXT, env: { ELEVENLABS_API_KEY: 'k' }, fetch }), e => e.code === 'not_configured');
  await assert.rejects(xaiTts({ text: TEXT, env: { XAI_API_KEY: 'none' }, fetch }), e => e.code === 'not_configured');
  assert.equal(fetch.calls.length, 0);
});

test('too_long over 400 characters, before any request', async () => {
  const fetch = fakeFetch();
  assert.deepEqual(await synth({ text: 'a'.repeat(401), prefer: 'xai', env: BOTH, fetch }), { ok: false, code: 'too_long' });
  assert.equal(fetch.calls.length, 0);
  const r = await synth({ text: 'a'.repeat(400), prefer: 'xai', env: BOTH, fetch });
  assert.equal(r.ok, true);
  assert.equal(r.chars, 400);
});

test('timeout when the first byte is not in within 3 s', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let cancelled = false;
  const fetch = fakeFetch(() => silent(() => { cancelled = true; }));
  let settled = false;
  const pending = synth({ text: TEXT, prefer: 'xai', env: XAI, fetch }).finally(() => { settled = true; });
  await tick(); // the headers are in; synth now waits for the first byte
  t.mock.timers.tick(2999);
  await tick();
  assert.equal(settled, false);
  t.mock.timers.tick(1);
  assert.deepEqual(await pending, { ok: false, code: 'timeout' });
  await tick();
  assert.equal(cancelled, true); // the slow stream was let go
  assert.equal(fetch.calls[0].init.signal.aborted, true); // and its request aborted
});

test('after a first-byte timeout the other voice is tried', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const fetch = fakeFetch(url => (url === EL_URL ? silent() : pcm(5, 6)));
  const pending = synth({ text: TEXT, prefer: 'elevenlabs', env: BOTH, fetch });
  await tick();
  t.mock.timers.tick(3000);
  const r = await pending;
  assert.equal(r.ok, true);
  assert.equal(r.provider, 'xai');
  assert.deepEqual(await bytes(r.body), [5, 6]);
  assert.deepEqual(fetch.calls.map(c => c.url), [EL_URL, XAI_URL]);
});

test('timeout also covers headers that never come, whether fetch honours the abort or not', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const deaf = () => new Promise(() => {});
  const honest = (url, init) =>
    new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)));
  for (const answer of [deaf, honest]) {
    const pending = synth({ text: TEXT, prefer: 'xai', env: XAI, fetch: fakeFetch(answer) });
    await tick();
    t.mock.timers.tick(3000);
    assert.deepEqual(await pending, { ok: false, code: 'timeout' });
  }
});

test('a caller abort ends synth at once and tries no other voice', async () => {
  const caller = new AbortController();
  const fetch = fakeFetch(() => {
    caller.abort();
    return silent();
  });
  const r = await synth({ text: TEXT, prefer: 'elevenlabs', env: BOTH, signal: caller.signal, fetch });
  assert.deepEqual(r, { ok: false, code: 'timeout' });
  assert.equal(fetch.calls.length, 1);
  // already aborted: no request at all
  const none = fakeFetch();
  assert.deepEqual(await synth({ text: TEXT, prefer: 'xai', env: XAI, signal: AbortSignal.abort(), fetch: none }), { ok: false, code: 'timeout' });
  assert.equal(none.calls.length, 0);
});

// A Workers-Cache-shaped fake: match(request), put(request, response).
function fakeCache() {
  const store = new Map();
  const log = [];
  return {
    store,
    log,
    async match(req) {
      log.push(['match', req.url]);
      const hit = store.get(req.url);
      return hit && new Response(hit.bytes, { headers: hit.headers });
    },
    async put(req, res) {
      log.push(['put', req.url]);
      store.set(req.url, { bytes: new Uint8Array(await res.arrayBuffer()), headers: res.headers });
    },
  };
}

test('cache key: hex SHA-256 of provider|voice|model|rate|text, stable', async () => {
  const key = await cacheKey('xai', 'naksh', '', 1, 'Hello');
  assert.equal(key, createHash('sha256').update('xai|naksh||1|Hello').digest('hex'));
  assert.match(key, /^[0-9a-f]{64}$/);
  assert.equal(await cacheKey('xai', 'naksh', '', 1, 'Hello'), key);
  assert.notEqual(await cacheKey('xai', 'naksh', '', 1.1, 'Hello'), key);
  assert.notEqual(await cacheKey('xai', 'eve', '', 1, 'Hello'), key);
  assert.notEqual(await cacheKey('xai', 'naksh', '', 1, 'Hello!'), key);
});

test('a short clip is stored through waitUntil, then served from the cache', async () => {
  const cache = fakeCache();
  const waits = [];
  const waitUntil = p => waits.push(p);
  const fetch = fakeFetch(() => pcm(1, 2, 3));
  const first = await synth({ text: 'Hello', prefer: 'xai', env: XAI, fetch, cache, waitUntil });
  assert.equal(first.cached, false);
  assert.deepEqual(await bytes(first.body), [1, 2, 3]);
  assert.equal(waits.length, 1);
  await Promise.all(waits);

  const url = `https://flo-tts.cache/${await cacheKey('xai', 'naksh', '', 1, 'Hello')}`;
  assert.deepEqual(cache.log, [['match', url], ['put', url]]);
  const saved = cache.store.get(url);
  assert.deepEqual([...saved.bytes], [1, 2, 3]);
  assert.equal(saved.headers.get('cache-control'), 'max-age=604800');
  assert.equal(saved.headers.get('content-type'), PCM_TYPE);

  const again = await synth({ text: 'Hello', prefer: 'xai', env: XAI, fetch, cache, waitUntil });
  assert.deepEqual({ ...again, body: null }, { ok: true, provider: 'xai', body: null, chars: 5, cached: true });
  assert.deepEqual(await bytes(again.body), [1, 2, 3]);
  assert.equal(fetch.calls.length, 1); // no second request

  // a different rate is a different clip
  const faster = await synth({ text: 'Hello', prefer: 'xai', rate: 1.2, env: XAI, fetch, cache, waitUntil });
  assert.equal(faster.cached, false);
  assert.equal(fetch.calls.length, 2);
});

test('the ElevenLabs cache key uses its voice id and model', async () => {
  const cache = fakeCache();
  await synth({ text: 'Hello', prefer: 'elevenlabs', rate: 1.1, env: EL, fetch: fakeFetch(), cache });
  const key = await cacheKey('elevenlabs', 'voice42', 'eleven_flash_v2_5', 1.1, 'Hello');
  assert.deepEqual(cache.log[0], ['match', `https://flo-tts.cache/${key}`]);
});

test('texts over 160 characters skip the cache', async () => {
  const cache = fakeCache();
  const fetch = fakeFetch();
  const r = await synth({ text: 'a'.repeat(161), prefer: 'xai', env: XAI, fetch, cache, waitUntil: () => assert.fail('no store') });
  assert.equal(r.ok, true);
  assert.deepEqual(await bytes(r.body), [1, 2, 3, 4]);
  assert.deepEqual(cache.log, []);
  await synth({ text: 'a'.repeat(160), prefer: 'xai', env: XAI, fetch, cache });
  assert.equal(cache.log[0][0], 'match');
});

test('cache trouble never fails synth or holds the stream back', async () => {
  const fetch = fakeFetch(() => pcm(4, 2));
  const broken = {
    match: async () => { throw new Error('cache down'); },
    put: async () => { throw new Error('cache down'); },
  };
  const bad = () => { throw new Error('waitUntil misuse'); };
  const r = await synth({ text: 'Hello', prefer: 'xai', env: XAI, fetch, cache: broken, waitUntil: bad });
  assert.equal(r.ok, true);
  assert.deepEqual(await bytes(r.body), [4, 2]);

  // a put that never reads its copy does not delay the caller's stream
  const stuck = { match: async () => undefined, put: () => new Promise(() => {}) };
  const r2 = await synth({ text: 'Hello', prefer: 'xai', env: XAI, fetch, cache: stuck, waitUntil: () => {} });
  assert.deepEqual(await bytes(r2.body), [4, 2]);

  // no waitUntil, and a cache without the right methods
  const r3 = await synth({ text: 'Hello', prefer: 'xai', env: XAI, fetch, cache: {} });
  assert.deepEqual(await bytes(r3.body), [4, 2]);
});

test('no text or key in any error, and nothing is logged', async t => {
  const spies = ['log', 'info', 'warn', 'error', 'debug'].map(name => t.mock.method(console, name));
  const secret = 'Priya ordered the blue kurta for 4,200 rupees';
  const failing = fakeFetch(() => status(500));
  const throwing = async () => { throw new Error(`boom: ${secret}`); };
  const seen = [
    await synth({ text: secret, prefer: 'elevenlabs', env: BOTH, fetch: failing }),
    await synth({ text: secret, prefer: 'xai', env: BOTH, fetch: throwing }),
    await synth({ text: secret.repeat(20), prefer: 'xai', env: BOTH, fetch: failing }),
    await synth({ text: secret, prefer: 'browser', env: BOTH, fetch: failing }),
  ];
  for (const fn of [elevenlabs, xaiTts]) {
    seen.push(await fn({ text: secret, env: BOTH, fetch: failing }).catch(e => e));
    seen.push(await fn({ text: secret, env: BOTH, fetch: throwing }).catch(e => e));
    seen.push(await fn({ text: secret, env: {}, fetch: failing }).catch(e => e));
  }
  for (const out of seen) {
    assert.ok(Object.keys(out).every(k => ['ok', 'code', 'status'].includes(k)), JSON.stringify(out));
    const text = `${JSON.stringify(out)} ${String(out)}`;
    for (const s of [secret, 'Priya', 'el-secret-key', 'xai-secret-key']) assert.ok(!text.includes(s), s);
  }
  for (const spy of spies) assert.equal(spy.mock.callCount(), 0);
});
