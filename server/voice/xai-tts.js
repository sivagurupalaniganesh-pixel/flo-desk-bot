// Grok (xAI) text-to-speech, streamed as raw PCM s16le, mono, 24 kHz (spec §7).
// xaiSetup is shared with stt.js: speech-to-text uses the same key and base URL.
// Errors are plain {code, status?} objects: never the text or the key.

export const XAI_VOICE = 'naksh';
const BASE = 'https://api.x.ai';

// '', 'none' and '-' mean "not set", as in server/config.js.
const val = v => {
  const s = String(v ?? '').trim();
  return s === 'none' || s === '-' ? '' : s;
};

// Key, base URL and voice; null when XAI_API_KEY is not set.
export function xaiSetup(env = {}) {
  const key = val(env.XAI_API_KEY);
  if (!key) return null;
  const base = (val(env.XAI_BASE_URL) || BASE).replace(/\/+$/, '');
  return { key, base, voice: val(env.XAI_VOICE) || XAI_VOICE };
}

export async function xaiTts({ text, voice, rate = 1, env = {}, signal, fetch = globalThis.fetch } = {}) {
  const s = xaiSetup(env);
  if (!s) throw { code: 'not_configured' };
  text = String(text ?? '');
  const body = JSON.stringify({
    text,
    voice_id: voice || s.voice,
    language: 'en',
    output_format: { codec: 'pcm', sample_rate: 24000 },
    speed: rate,
  });
  let res;
  try {
    res = await fetch(`${s.base}/v1/tts`, {
      method: 'POST',
      headers: { authorization: `Bearer ${s.key}`, 'content-type': 'application/json' },
      body,
      signal,
    });
  } catch {
    throw { code: 'provider_error' };
  }
  if (!res.ok || !res.body) {
    res.body?.cancel().catch(() => {});
    throw { code: 'provider_error', status: res.status };
  }
  return { body: res.body, chars: text.length };
}
