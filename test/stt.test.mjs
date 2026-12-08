// WP5 voice in: transcribe() with xAI speech-to-text. No network: every fetch is faked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { transcribe } from '../server/voice/stt.js';
import * as voice from '../server/voice/index.js';

const ENV = { XAI_API_KEY: 'xai-secret-key' };
const AUDIO = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3, 4]).buffer; // starts like a WebM file
const SAID = 'How are we doing today?';

// A fetch that records every call and answers with answer(url, init).
function fakeFetch(answer = () => Response.json({ text: SAID, language: 'en', duration: 2.4 })) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init, headers: new Headers(init.headers) });
    return answer(String(url), init);
  };
  fetch.calls = calls;
  return fetch;
}

const fileOf = form => [...form.entries()].at(-1);

test('the voice module re-exports transcribe', () => {
  assert.equal(voice.transcribe, transcribe);
});

test('fields in order: language, format, the keyterms, then the file last', async () => {
  const fetch = fakeFetch();
  const r = await transcribe({ body: AUDIO, type: 'audio/webm;codecs=opus', env: ENV, fetch });
  assert.equal(r.ok, true);
  const form = fetch.calls[0].init.body;
  assert.ok(form instanceof FormData);
  const entries = [...form.entries()];
  assert.deepEqual(entries.slice(0, -1), [
    ['language', 'en'],
    ['format', 'true'],
    ['keyterm', 'Shopify'],
    ['keyterm', 'Amazon'],
    ['keyterm', 'Flipkart'],
    ['keyterm', 'Flo'],
    ['keyterm', 'lakh'],
    ['keyterm', 'crore'],
  ]);
  const [name, file] = entries.at(-1);
  assert.equal(name, 'file');
  assert.equal(file.name, 'audio.webm');
  assert.equal(file.type, 'audio/webm');
  assert.deepEqual(new Uint8Array(await file.arrayBuffer()), new Uint8Array(AUDIO));

  // on the wire as well: the file part comes after every other part
  const wire = await new Request('https://example.test/', { method: 'POST', body: form }).text();
  const at = s => wire.indexOf(s);
  assert.ok(at('name="language"') < at('name="format"'));
  assert.ok(at('name="format"') < at('name="keyterm"'));
  assert.ok(wire.lastIndexOf('name="keyterm"') < at('name="file"; filename="audio.webm"'));
  assert.equal(wire.split('Content-Disposition').length - 1, 9);
});

test('Bearer header, URL and signal', async () => {
  const caller = new AbortController();
  const fetch = fakeFetch();
  await transcribe({ body: AUDIO, type: 'audio/mp4', env: ENV, signal: caller.signal, fetch });
  const [call] = fetch.calls;
  assert.equal(call.url, 'https://api.x.ai/v1/stt');
  assert.equal(call.init.method, 'POST');
  assert.equal(call.headers.get('authorization'), 'Bearer xai-secret-key');
  assert.equal(call.headers.get('content-type'), null); // fetch adds the multipart boundary itself
  assert.equal(call.init.signal, caller.signal);

  const local = fakeFetch();
  await transcribe({ body: AUDIO, type: 'audio/mp4', env: { ...ENV, XAI_BASE_URL: 'http://127.0.0.1:8782/' }, fetch: local });
  assert.equal(local.calls[0].url, 'http://127.0.0.1:8782/v1/stt');
});

test('parses {text, language, duration} into {ok, text, seconds}', async () => {
  assert.deepEqual(await transcribe({ body: AUDIO, type: 'audio/ogg', env: ENV, fetch: fakeFetch() }), {
    ok: true,
    text: SAID,
    seconds: 2.4,
  });
  // no duration reported: the hub's estimate of bytes / 16000 stands
  const noDuration = fakeFetch(() => Response.json({ text: ` ${SAID}\n` }));
  assert.deepEqual(await transcribe({ body: AUDIO, type: 'audio/ogg', env: ENV, fetch: noDuration }), {
    ok: true,
    text: SAID,
    seconds: AUDIO.byteLength / 16000,
  });
});

test('content types map to file names; parameters are ignored', async () => {
  const cases = {
    'audio/webm': 'audio.webm',
    'audio/webm;codecs=opus': 'audio.webm',
    'audio/ogg; codecs=opus': 'audio.ogg',
    'audio/mp4': 'audio.m4a',
    'audio/mp4;codecs=mp4a.40.2': 'audio.m4a',
    'audio/m4a': 'audio.m4a',
    'audio/mpeg': 'audio.mp3',
    'audio/wav': 'audio.wav',
    'audio/x-wav': 'audio.wav',
    'Audio/WebM': 'audio.webm',
  };
  for (const [type, filename] of Object.entries(cases)) {
    const fetch = fakeFetch();
    assert.equal((await transcribe({ body: AUDIO, type, env: ENV, fetch })).ok, true, type);
    const [name, file] = fileOf(fetch.calls[0].init.body);
    assert.equal(name, 'file');
    assert.equal(file.name, filename, type);
  }
});

test('1 MB plus 1 byte gives too_long; exactly 1 MB is sent', async () => {
  const fetch = fakeFetch();
  assert.deepEqual(await transcribe({ body: new ArrayBuffer(1_048_577), type: 'audio/webm', env: ENV, fetch }), {
    ok: false,
    code: 'too_long',
  });
  assert.equal(fetch.calls.length, 0);
  assert.equal((await transcribe({ body: new ArrayBuffer(1_048_576), type: 'audio/webm', env: ENV, fetch })).ok, true);
  assert.equal(fileOf(fetch.calls[0].init.body)[1].size, 1_048_576);
});

test('audio/x-unknown and other types give unsupported', async () => {
  const fetch = fakeFetch();
  for (const type of ['audio/x-unknown', 'video/webm', 'audio/webmx', 'text/plain', '', undefined, 'constructor']) {
    assert.deepEqual(await transcribe({ body: AUDIO, type, env: ENV, fetch }), { ok: false, code: 'unsupported' }, String(type));
  }
  assert.equal(fetch.calls.length, 0);
});

test('upstream trouble gives stt_error', async () => {
  const answers = {
    500: () => new Response('{"error":"internal"}', { status: 500 }),
    401: () => new Response('{"error":"bad key"}', { status: 401 }),
    'not json': () => new Response('<html>oops</html>'),
    'no text': () => Response.json({ duration: 1 }),
    'null json': () => Response.json(null),
    network: () => Promise.reject(new TypeError('network down')),
  };
  for (const [name, answer] of Object.entries(answers)) {
    const r = await transcribe({ body: AUDIO, type: 'audio/webm', env: ENV, fetch: fakeFetch(answer) });
    assert.deepEqual(r, { ok: false, code: 'stt_error' }, name);
  }
  // an empty recording is not sent at all
  const fetch = fakeFetch();
  assert.deepEqual(await transcribe({ body: new ArrayBuffer(0), type: 'audio/webm', env: ENV, fetch }), { ok: false, code: 'stt_error' });
  assert.equal(fetch.calls.length, 0);
});

test('not_configured without XAI_API_KEY', async () => {
  const fetch = fakeFetch();
  for (const env of [{}, { XAI_API_KEY: '' }, { XAI_API_KEY: 'none' }, { XAI_BASE_URL: 'http://127.0.0.1:8782' }]) {
    assert.deepEqual(await transcribe({ body: AUDIO, type: 'audio/webm', env, fetch }), { ok: false, code: 'not_configured' });
  }
  assert.deepEqual(await transcribe(), { ok: false, code: 'not_configured' });
  assert.equal(fetch.calls.length, 0);
});

test('no transcript or key in any error, and nothing is logged', async t => {
  const spies = ['log', 'info', 'warn', 'error', 'debug'].map(name => t.mock.method(console, name));
  const leaky = () => new Response(JSON.stringify({ error: `could not finish: ${SAID}` }), { status: 502 });
  const throwing = async () => { throw new Error(`boom: ${SAID}`); };
  const seen = [
    await transcribe({ body: AUDIO, type: 'audio/webm', env: ENV, fetch: fakeFetch(leaky) }),
    await transcribe({ body: AUDIO, type: 'audio/webm', env: ENV, fetch: throwing }),
    await transcribe({ body: AUDIO, type: 'audio/webm', env: ENV, fetch: fakeFetch(() => new Response(SAID)) }),
  ];
  for (const out of seen) {
    assert.deepEqual(out, { ok: false, code: 'stt_error' });
    assert.ok(!JSON.stringify(out).includes('xai-secret-key'));
  }
  for (const spy of spies) assert.equal(spy.mock.callCount(), 0);
});
