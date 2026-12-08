// Speech-to-text with xAI (spec §7). The audio goes up as multipart form data with
// the file as the LAST field. The transcript never goes into an error or a log.
import { xaiSetup } from './xai-tts.js';

export const MAX_AUDIO_BYTES = 1_048_576; // 1 MB
export const KEYTERMS = ['Shopify', 'Amazon', 'Flipkart', 'Flo', 'lakh', 'crore'];

// Content type without parameters (";codecs=opus" etc.) -> file extension.
const EXT = new Map([
  ['audio/webm', 'webm'], ['audio/ogg', 'ogg'],
  ['audio/mp4', 'm4a'], ['audio/m4a', 'm4a'],
  ['audio/mpeg', 'mp3'],
  ['audio/wav', 'wav'], ['audio/x-wav', 'wav'],
]);

const fail = code => ({ ok: false, code });

export async function transcribe({ body, type, env = {}, signal, fetch = globalThis.fetch } = {}) {
  const xai = xaiSetup(env);
  if (!xai) return fail('not_configured');
  const mime = String(type ?? '').split(';')[0].trim().toLowerCase();
  const ext = EXT.get(mime);
  if (!ext) return fail('unsupported');
  const size = body?.byteLength ?? body?.size ?? 0;
  if (size > MAX_AUDIO_BYTES) return fail('too_long');
  if (!size) return fail('stt_error'); // nothing was recorded

  const form = new FormData();
  form.append('language', 'en');
  form.append('format', 'true');
  for (const term of KEYTERMS) form.append('keyterm', term);
  form.append('file', new Blob([body], { type: mime }), `audio.${ext}`); // must stay last

  try {
    const res = await fetch(`${xai.base}/v1/stt`, {
      method: 'POST',
      headers: { authorization: `Bearer ${xai.key}` }, // fetch sets the multipart boundary
      body: form,
      signal,
    });
    if (!res.ok) {
      res.body?.cancel().catch(() => {});
      return fail('stt_error');
    }
    const { text, duration } = await res.json();
    if (typeof text !== 'string') return fail('stt_error');
    // No reported duration: fall back to the hub's own estimate (Content-Length / 16000).
    const seconds = typeof duration === 'number' && duration >= 0 ? duration : size / 16000;
    return { ok: true, text: text.trim(), seconds };
  } catch {
    return fail('stt_error');
  }
}
