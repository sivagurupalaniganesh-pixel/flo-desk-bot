// shared/protocol.js: the messages between Flo's hub and its devices (protocol v2).
//
// Every JSON message is flat: { v: 2, type, id, at, ...fields }. Hub events also
// carry seq. A text message is at most 16 KB. ping and pong are exactly
// {"v":2,"type":"ping"} and {"v":2,"type":"pong"}, so the hub's runtime can
// answer a ping without waking up. The full tables are in docs/PROTOCOL.md.
//
// Binary frames (phase 2: the ESP32's speech and microphone) are
// [u8 channel][u8 stream][u16 seq, little-endian][PCM s16le mono].
//
// Exports: PROTO, DEVICE_TYPES, HUB_TYPES, LIMITS, CH, CLOSE, msg, parse, validate, frame, unframe, newId

export const PROTO = 2;
export const DEVICE_TYPES = ['hello', 'presence', 'ask', 'ask.cancel', 'settings.set', 'action', 'listen.start', 'listen.stop', 'ack', 'ping', 'ota.status'];
export const HUB_TYPES = ['hello.ok', 'state', 'sales.today', 'order.new', 'orders.burst', 'orders.late', 'milestone', 'welcome', 'reminder.due',
  'say', 'reply.face', 'reply.sentence', 'reply.done', 'reply.error', 'settings', 'mode', 'speaker', 'face', 'gesture', 'ring',
  'listen.partial', 'listen.final', 'ota.available', 'error', 'pong'];
export const LIMITS = { maxText: 16384, maxAsk: 500, maxReplay: 200 };
export const CH = { SPEECH_OUT: 0x10, MIC_IN: 0x20 };
export const CLOSE = { BAD_MESSAGES: 4400, UNAUTHORIZED: 4401, NO_HELLO: 4408, REPLACED: 4409, TOO_MANY_DEVICES: 4429 };

const KNOWN = new Set([...DEVICE_TYPES, ...HUB_TYPES]);
const BARE = new Set(['ping', 'pong']);
const RESERVED = new Set(['v', 'type', 'id', 'at', 'seq']);

// A short random id: prefix + 10 base64url characters.
export function newId(prefix = 'm_') {
  const b = crypto.getRandomValues(new Uint8Array(8));
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return prefix + btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '').slice(0, 10);
}

// One message. data may not set v, type, id, at or seq; those come from opts.
export function msg(type, data = {}, { id, seq, at } = {}) {
  if (BARE.has(type)) return { v: PROTO, type };
  const m = { v: PROTO, type, id: id ?? newId(), at: at ?? new Date().toISOString() };
  if (seq != null) m.seq = seq;
  for (const [k, val] of Object.entries(data || {})) if (!RESERVED.has(k)) m[k] = val;
  return m;
}

const byteLength = s => new TextEncoder().encode(s).length;

// A received text message: { ok: true, m } or { ok: false, code }.
export function parse(text) {
  if (typeof text !== 'string') return { ok: false, code: 'bad_json' };
  if (text.length > LIMITS.maxText || byteLength(text) > LIMITS.maxText) return { ok: false, code: 'too_big' };
  let m;
  try { m = JSON.parse(text); } catch { return { ok: false, code: 'bad_json' }; }
  if (m === null || typeof m !== 'object' || Array.isArray(m)) return { ok: false, code: 'bad_json' };
  if (m.v !== PROTO) return { ok: false, code: 'bad_version' };
  if (typeof m.type !== 'string' || !KNOWN.has(m.type)) return { ok: false, code: 'unknown_type' };
  return { ok: true, m };
}

const isObj = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const isCount = x => Number.isSafeInteger(x) && x >= 0;
const TURN_ID = /^t_[A-Za-z0-9_-]{10}$/;
const PRESENCE_SOURCES = ['camera', 'computer', 'radar', 'touch', 'always', 'visibility'];
const PRESENCE_MODES = ['off', 'camera', 'computer', 'radar'];

// What is wrong with a message, by its type's fields (an empty list when nothing is).
export function validate(m) {
  const p = [];
  if (!isObj(m)) return ['not an object'];
  if (m.v !== PROTO) p.push('v is not 2');
  if (!KNOWN.has(m.type)) return [...p, `unknown type ${String(m.type)}`];
  if (!BARE.has(m.type) && m.id != null && (typeof m.id !== 'string' || m.id.length > 64)) p.push('id is not a short text');
  switch (m.type) {
    case 'hello':
      if (m.proto !== PROTO) p.push('proto is not 2');
      if (!isObj(m.device) || typeof m.device.kind !== 'string' || !m.device.kind) p.push('device.kind is missing');
      if (!isObj(m.caps)) p.push('caps is missing');
      if (!isObj(m.presence) || !PRESENCE_MODES.includes(m.presence.mode)) p.push('presence.mode is not off, camera, computer or radar');
      if (m.resume != null && !(isObj(m.resume) && isCount(m.resume.lastSeq))) p.push('resume.lastSeq is not a count');
      break;
    case 'presence':
      if (typeof m.here !== 'boolean') p.push('here is not true or false');
      if (!PRESENCE_SOURCES.includes(m.source)) p.push('source is not a presence source');
      if (m.confidence != null && !(typeof m.confidence === 'number' && m.confidence >= 0 && m.confidence <= 1)) p.push('confidence is not 0 to 1');
      break;
    case 'ask':
      if (!TURN_ID.test(String(m.turnId))) p.push('turnId is not t_ and 10 characters');
      if (typeof m.text !== 'string' || !m.text.trim()) p.push('text is empty');
      else if (m.text.length > LIMITS.maxAsk) p.push(`text is over ${LIMITS.maxAsk} characters`);
      if (!['voice', 'typed'].includes(m.via)) p.push('via is not voice or typed');
      break;
    case 'ask.cancel':
      if (!TURN_ID.test(String(m.turnId))) p.push('turnId is not t_ and 10 characters');
      break;
    case 'settings.set':
      if (!isObj(m.patch)) p.push('patch is not an object');
      break;
    case 'action':
      if (!['hush', 'wake', 'sleep'].includes(m.name)) p.push('name is not hush, wake or sleep');
      break;
    case 'ack':
      if (!isCount(m.seq)) p.push('seq is not a count');
      break;
    case 'reply.face': case 'reply.sentence': case 'reply.done': case 'reply.error':
      if (!TURN_ID.test(String(m.turnId))) p.push('turnId is not t_ and 10 characters');
      break;
    default:
      break;
  }
  if (HUB_TYPES.includes(m.type) && !BARE.has(m.type) && !m.type.startsWith('reply.') && m.type !== 'hello.ok' && m.type !== 'error'
      && m.seq != null && !isCount(m.seq)) p.push('seq is not a count');
  return p;
}

// A binary frame: [u8 ch][u8 stream][u16 seq LE][PCM s16le mono].
export function frame(ch, stream, seq, pcm) {
  const samples = pcm instanceof Int16Array ? pcm : new Int16Array(pcm.buffer ? pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.byteLength) : pcm);
  const out = new Uint8Array(4 + samples.length * 2);
  const dv = new DataView(out.buffer);
  dv.setUint8(0, ch & 0xff);
  dv.setUint8(1, stream & 0xff);
  dv.setUint16(2, seq & 0xffff, true);
  for (let i = 0; i < samples.length; i++) dv.setInt16(4 + i * 2, samples[i], true);
  return out;
}

// The reverse of frame(): { ch, stream, seq, pcm: Int16Array }.
export function unframe(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (u8.length < 4 || (u8.length - 4) % 2) throw Object.assign(new Error('bad frame'), { code: 'bad_frame' });
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const pcm = new Int16Array((u8.length - 4) / 2);
  for (let i = 0; i < pcm.length; i++) pcm[i] = dv.getInt16(4 + i * 2, true);
  return { ch: dv.getUint8(0), stream: dv.getUint8(1), seq: dv.getUint16(2, true), pcm };
}
