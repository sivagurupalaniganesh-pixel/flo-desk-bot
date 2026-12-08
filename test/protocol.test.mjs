// The messages between the hub and its devices (shared/protocol.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PROTO, DEVICE_TYPES, HUB_TYPES, LIMITS, CH, msg, parse, validate, frame, unframe, newId } from '../shared/protocol.js';

const AT = '2026-12-08T10:30:00.000Z';

test('the type lists and limits', () => {
  assert.equal(PROTO, 2);
  assert.equal(DEVICE_TYPES.length, 11);
  assert.equal(HUB_TYPES.length, 25);
  assert.deepEqual(LIMITS, { maxText: 16384, maxAsk: 500, maxReplay: 200 });
  assert.deepEqual(CH, { SPEECH_OUT: 0x10, MIC_IN: 0x20 });
});

test('a message is flat, and data cannot overwrite its envelope', () => {
  assert.deepEqual(msg('order.new', { order: { id: 1 }, v: 9, type: 'x', id: 'evil' }, { id: 'm_1', seq: 7, at: AT }),
    { v: 2, type: 'order.new', id: 'm_1', at: AT, seq: 7, order: { id: 1 } });
  const m = msg('say', { kind: 'line' });
  assert.match(m.id, /^m_[A-Za-z0-9_-]{10}$/);
  assert.ok(!Number.isNaN(Date.parse(m.at)));
  assert.equal('seq' in m, false);
  assert.equal(JSON.stringify(msg('ping')), '{"v":2,"type":"ping"}');
  assert.equal(JSON.stringify(msg('pong', { id: 'x' })), '{"v":2,"type":"pong"}');
  assert.match(newId('t_'), /^t_[A-Za-z0-9_-]{10}$/);
});

test('parse: bad JSON, the wrong version, an unknown type, too big', () => {
  assert.deepEqual(parse('{"v":2,"type":"ping"}'), { ok: true, m: { v: 2, type: 'ping' } });
  assert.deepEqual(parse('{'), { ok: false, code: 'bad_json' });
  assert.deepEqual(parse('[1]'), { ok: false, code: 'bad_json' });
  assert.deepEqual(parse('null'), { ok: false, code: 'bad_json' });
  assert.deepEqual(parse(42), { ok: false, code: 'bad_json' });
  assert.deepEqual(parse('{"v":1,"type":"ping"}'), { ok: false, code: 'bad_version' });
  assert.deepEqual(parse('{"v":2,"type":"rm -rf"}'), { ok: false, code: 'unknown_type' });
  assert.deepEqual(parse(JSON.stringify({ v: 2, type: 'ask', text: 'x'.repeat(LIMITS.maxText) })), { ok: false, code: 'too_big' });
  assert.deepEqual(parse(JSON.stringify({ v: 2, type: 'ask', text: 'é'.repeat(9000) })), { ok: false, code: 'too_big' }, 'bytes, not characters');
});

test('validate: the fields each device message needs', () => {
  const hello = { v: 2, type: 'hello', id: 'm_1', at: AT, proto: 2, device: { kind: 'phone', model: 'Pixel', app: '1' },
    caps: { speak: ['pcm_24000', 'browser'], listen: ['browser'] }, presence: { mode: 'camera', here: true }, resume: { lastSeq: 12 } };
  assert.deepEqual(validate(hello), []);
  assert.deepEqual(validate({ ...hello, resume: null }), []);
  assert.deepEqual(validate({ ...hello, proto: 1, resume: { lastSeq: -1 } }), ['proto is not 2', 'resume.lastSeq is not a count']);
  assert.deepEqual(validate({ v: 2, type: 'ask', turnId: 't_abcdefghij', text: 'How are we doing?', via: 'voice' }), []);
  assert.deepEqual(validate({ v: 2, type: 'ask', turnId: 't_short', text: ' ', via: 'shout' }),
    ['turnId is not t_ and 10 characters', 'text is empty', 'via is not voice or typed']);
  assert.deepEqual(validate({ v: 2, type: 'ask', turnId: 't_abcdefghij', text: 'x'.repeat(501), via: 'typed' }), ['text is over 500 characters']);
  assert.deepEqual(validate({ v: 2, type: 'presence', here: true, source: 'radar', confidence: 0.8 }), []);
  assert.deepEqual(validate({ v: 2, type: 'presence', here: 'yes', source: 'psychic' }), ['here is not true or false', 'source is not a presence source']);
  assert.deepEqual(validate({ v: 2, type: 'action', name: 'hush' }), []);
  assert.deepEqual(validate({ v: 2, type: 'action', name: 'dance' }), ['name is not hush, wake or sleep']);
  assert.deepEqual(validate({ v: 2, type: 'ack', seq: 3 }), []);
  assert.deepEqual(validate({ v: 2, type: 'ack', seq: '3' }), ['seq is not a count']);
  assert.deepEqual(validate({ v: 2, type: 'settings.set', patch: { rate: 1.1 } }), []);
  assert.deepEqual(validate({ v: 2, type: 'ping' }), []);
  assert.deepEqual(validate({ v: 2, type: 'nope' }), ['unknown type nope']);
});

test('binary frames go there and back', () => {
  const pcm = Int16Array.from([0, 1, -1, 32767, -32768, 1234]);
  const f = frame(CH.SPEECH_OUT, 3, 65535, pcm);
  assert.equal(f.length, 4 + pcm.length * 2);
  assert.deepEqual([...f.slice(0, 4)], [0x10, 3, 0xff, 0xff]);
  assert.deepEqual([...f.slice(4, 8)], [0, 0, 1, 0], 'little-endian samples');
  const back = unframe(f);
  assert.equal(back.ch, CH.SPEECH_OUT);
  assert.equal(back.stream, 3);
  assert.equal(back.seq, 65535);
  assert.deepEqual([...back.pcm], [...pcm]);
  assert.deepEqual([...unframe(frame(CH.MIC_IN, 0, 1, new Uint8Array([1, 0, 255, 255]))).pcm], [1, -1]);
  assert.throws(() => unframe(new Uint8Array([1, 2, 3])), e => e.code === 'bad_frame');
});
