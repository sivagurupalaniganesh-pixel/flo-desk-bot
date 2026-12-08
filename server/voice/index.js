// Flo's voice (spec §7). synth() turns one sentence into a stream of raw PCM
// (s16le, mono, 24 kHz) from ElevenLabs or Grok; transcribe() (voice in) is in stt.js.
// Nothing here logs, and no error carries the text, a transcript or a key.
import { elevenlabs, elevenlabsSetup } from './elevenlabs.js';
import { xaiTts, xaiSetup } from './xai-tts.js';

export { elevenlabs, xaiTts };
export { transcribe } from './stt.js';

export const PCM_TYPE = 'audio/pcm;rate=24000;channels=1;encoding=s16le';
export const MAX_TEXT = 400; // characters
export const FIRST_BYTE_MS = 3000;
export const CACHE_TEXT = 160; // longer texts are not cached
export const CACHE_SECONDS = 604800; // 7 days
const TIMEOUT = { code: 'timeout' };

// The speaking rate: 1 unless a number is given, and always within 0.7–1.3.
export function clampRate(rate) {
  const r = parseFloat(rate);
  return Number.isFinite(r) ? Math.min(1.3, Math.max(0.7, r)) : 1;
}

// Hex SHA-256 of "provider|voice|model|rate|text": the cache key of one clip.
export async function cacheKey(provider, voice, model, rate, text) {
  const data = new TextEncoder().encode(`${provider}|${voice}|${model}|${rate}|${text}`);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return Array.from(hash, b => b.toString(16).padStart(2, '0')).join('');
}

export async function synth({ text, prefer, rate, env = {}, signal, fetch = globalThis.fetch, cache, waitUntil } = {}) {
  const voices = voicesFor(prefer, env);
  if (!voices.length) return { ok: false, code: 'not_configured' };
  text = String(text ?? '');
  if (text.length > MAX_TEXT) return { ok: false, code: 'too_long' };
  rate = clampRate(rate);
  const chars = text.length;
  let code = 'provider_error';
  for (const v of voices) {
    if (signal?.aborted) break;
    const req = cache && chars <= CACHE_TEXT ? await cacheRequest(v, rate, text) : null;
    const hit = req && (await lookup(cache, req));
    if (hit) return { ok: true, provider: v.name, body: hit, chars, cached: true };
    try {
      const body = await firstByte(v.call, { text, rate, env, signal, fetch });
      return { ok: true, provider: v.name, body: req ? keep(cache, req, body, waitUntil) : body, chars, cached: false };
    } catch (e) {
      code = e?.code === 'timeout' ? 'timeout' : 'provider_error';
    }
  }
  // A caller that aborted gets timeout, and no further voice is tried.
  return { ok: false, code: signal?.aborted ? 'timeout' : code };
}

// The server voices that have keys, the preferred one first. 'browser' means none;
// 'auto' (or anything else) means ElevenLabs, then Grok.
function voicesFor(prefer, env) {
  if (prefer === 'browser') return [];
  const el = elevenlabsSetup(env);
  const xa = xaiSetup(env);
  const voices = [
    el && { name: 'elevenlabs', voice: el.voiceId, model: el.model, call: a => elevenlabs({ ...a, voiceId: el.voiceId, model: el.model }) },
    // xAI TTS has no model to choose, so that part of its cache key is empty.
    xa && { name: 'xai', voice: xa.voice, model: '', call: a => xaiTts({ ...a, voice: xa.voice }) },
  ];
  if (prefer === 'xai') voices.reverse();
  return voices.filter(Boolean);
}

// Start one provider and resolve with its stream once the first audio byte is in.
// Rejects with {code: 'timeout'} after FIRST_BYTE_MS or when the caller aborts.
function firstByte(call, args) {
  const stop = new AbortController();
  const signal = args.signal ? AbortSignal.any([args.signal, stop.signal]) : stop.signal;
  return new Promise((resolve, reject) => {
    let reader;
    const timer = setTimeout(() => stop.abort(), FIRST_BYTE_MS);
    const settle = (fn, value) => {
      clearTimeout(timer);
      signal.removeEventListener('abort', quit);
      fn(value);
    };
    const quit = () => {
      reader?.cancel().catch(() => {});
      settle(reject, TIMEOUT);
    };
    if (signal.aborted) return quit();
    signal.addEventListener('abort', quit);
    (async () => {
      const { body } = await call({ ...args, signal });
      reader = body.getReader();
      if (signal.aborted) return quit(); // the answer came after we gave up
      for (;;) {
        const { done, value } = await reader.read();
        if (signal.aborted) return; // quit() has answered already
        if (done) throw { code: 'provider_error' }; // a stream with no audio
        if (value?.byteLength) return settle(resolve, rejoin(value, reader));
      }
    })().catch(e => {
      reader?.cancel().catch(() => {});
      settle(reject, e); // after an abort, quit() has settled first and this is a no-op
    });
  });
}

// The rest of the provider's stream with the chunk already read put back in front.
function rejoin(first, reader) {
  return new ReadableStream({
    start(c) { c.enqueue(first); },
    async pull(c) {
      const { done, value } = await reader.read();
      if (done) c.close();
      else c.enqueue(value);
    },
    cancel(reason) { return reader.cancel(reason); },
  });
}

// The cache is best effort: none of these three ever throws.
async function cacheRequest(v, rate, text) {
  try {
    return new Request(`https://flo-tts.cache/${await cacheKey(v.name, v.voice, v.model, rate, text)}`);
  } catch {
    return null;
  }
}

async function lookup(cache, req) {
  try {
    const res = await cache.match(req);
    return res?.ok && res.body ? res.body : null;
  } catch {
    return null;
  }
}

// Store a copy through waitUntil; the caller reads its own half of the tee, undelayed.
function keep(cache, req, body, waitUntil) {
  const [mine, copy] = body.tee();
  try {
    const headers = { 'content-type': PCM_TYPE, 'cache-control': `max-age=${CACHE_SECONDS}` };
    const put = Promise.resolve(cache.put(req, new Response(copy, { headers }))).catch(() => {});
    waitUntil?.(put);
  } catch {
    copy.cancel().catch(() => {});
  }
  return mine;
}
