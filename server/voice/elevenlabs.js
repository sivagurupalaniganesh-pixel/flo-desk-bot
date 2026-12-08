// ElevenLabs text-to-speech, streamed as raw PCM s16le, mono, 24 kHz (spec §7).
// Errors are plain {code, status?} objects: never the text or the key.

export const ELEVENLABS_MODEL = 'eleven_flash_v2_5';
// ElevenLabs takes a speed from 0.7 to 1.2; Flo's rate goes to 1.3, so the top is held at 1.2 here.
export const ELEVENLABS_SPEED = [0.7, 1.2];
const speedFor = rate => {
  const r = Number(rate);
  return Number.isFinite(r) ? Math.min(ELEVENLABS_SPEED[1], Math.max(ELEVENLABS_SPEED[0], r)) : 1;
};
const BASE = 'https://api.elevenlabs.io';

// '', 'none' and '-' mean "not set", as in server/config.js.
const val = v => {
  const s = String(v ?? '').trim();
  return s === 'none' || s === '-' ? '' : s;
};

// Key, base URL, voice and model; null unless both the key and the voice id are set.
export function elevenlabsSetup(env = {}) {
  const key = val(env.ELEVENLABS_API_KEY);
  const voiceId = val(env.ELEVENLABS_VOICE_ID);
  if (!key || !voiceId) return null;
  const base = (val(env.ELEVENLABS_BASE_URL) || BASE).replace(/\/+$/, '');
  return { key, base, voiceId, model: val(env.ELEVENLABS_MODEL) || ELEVENLABS_MODEL };
}

export async function elevenlabs({ text, voiceId, model, rate = 1, env = {}, signal, fetch = globalThis.fetch } = {}) {
  const s = elevenlabsSetup(env);
  if (!s) throw { code: 'not_configured' };
  text = String(text ?? '');
  const url = `${s.base}/v1/text-to-speech/${encodeURIComponent(voiceId || s.voiceId)}/stream?output_format=pcm_24000`;
  const body = JSON.stringify({
    text,
    model_id: model || s.model,
    language_code: 'en',
    voice_settings: { stability: 0.45, similarity_boost: 0.8, style: 0.2, speed: speedFor(rate), use_speaker_boost: true },
  });
  let res;
  try {
    res = await fetch(url, { method: 'POST', headers: { 'xi-api-key': s.key, 'content-type': 'application/json' }, body, signal });
  } catch {
    throw { code: 'provider_error' };
  }
  if (!res.ok || !res.body) {
    res.body?.cancel().catch(() => {});
    throw { code: 'provider_error', status: res.status };
  }
  return { body: res.body, chars: text.length };
}
