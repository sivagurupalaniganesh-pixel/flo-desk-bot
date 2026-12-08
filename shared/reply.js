// shared/reply.js: what Flo's AI writes, made safe to show, to say and to trust.
//
// The AI starts every reply with a face tag, [happy] or [happy nod], and may
// open one later sentence with another. parseReply() reads the tags and splits
// the text into sentences while it streams in, holding back a tag that is still
// arriving. policyFace() keeps the face honest (no "excited" every minute).
// speechText() turns a sentence into words a voice reads well: every number
// in Indian English words, because the voice service does not read numbers on
// every plan. factsFrom() and groundSentence() check that every amount, order
// count, percent and order reference the AI says came from Flo's own data.
//
// Exports: REPLY_EXPRESSIONS, REPLY_GESTURES, parseReply, readTag, policyFace,
//          numberWords, speechText, factsFrom, groundSentence, stripMarkup
import { parseRupees, spokenRupees } from './logic.js';

export const REPLY_EXPRESSIONS = ['neutral', 'happy', 'excited', 'proud', 'love', 'surprised', 'sad', 'worried', 'caring', 'focused', 'dizzy', 'sleepy'];
export const REPLY_GESTURES = ['nod', 'shake', 'bounce', 'wink', 'blink', 'giggle', 'wobble', 'look-around'];

const EXPR_SYN = {
  smile: 'happy', smiles: 'happy', smiling: 'happy', grin: 'happy', grinning: 'happy', glad: 'happy', cheerful: 'happy', joy: 'happy',
  joyful: 'happy', laugh: 'happy', laughing: 'happy', pleased: 'happy', delighted: 'happy', content: 'happy',
  thrilled: 'excited', ecstatic: 'excited', hyped: 'excited', excitement: 'excited', celebrate: 'excited', celebrating: 'excited',
  pride: 'proud', triumphant: 'proud', loving: 'love', heart: 'love', hearts: 'love', affectionate: 'love', adoring: 'love',
  shocked: 'surprised', surprise: 'surprised', amazed: 'surprised', astonished: 'surprised', wow: 'surprised',
  unhappy: 'sad', upset: 'sad', down: 'sad', crying: 'sad', disappointed: 'sad', sorry: 'sad',
  concerned: 'worried', anxious: 'worried', nervous: 'worried', worry: 'worried', uneasy: 'worried',
  care: 'caring', kind: 'caring', gentle: 'caring', warm: 'caring', supportive: 'caring', sympathetic: 'caring', empathetic: 'caring', soft: 'caring',
  thinking: 'focused', thoughtful: 'focused', curious: 'focused', serious: 'focused', determined: 'focused', think: 'focused', hmm: 'focused', focus: 'focused',
  confused: 'dizzy', dazed: 'dizzy', tired: 'sleepy', yawn: 'sleepy', yawning: 'sleepy', sleep: 'sleepy', drowsy: 'sleepy',
  calm: 'neutral', normal: 'neutral', default: 'neutral', plain: 'neutral',
};
const GEST_SYN = {
  nods: 'nod', nodding: 'nod', yes: 'nod', shakes: 'shake', shaking: 'shake', headshake: 'shake', no: 'shake',
  bounces: 'bounce', bouncing: 'bounce', jump: 'bounce', hop: 'bounce', winks: 'wink', winking: 'wink',
  blinks: 'blink', blinking: 'blink', giggles: 'giggle', giggling: 'giggle', chuckle: 'giggle', chuckles: 'giggle',
  wobbles: 'wobble', wobbling: 'wobble', sway: 'wobble', tilt: 'wobble', lookaround: 'look-around', glance: 'look-around',
};
const asExpr = w => (REPLY_EXPRESSIONS.includes(w) ? w : EXPR_SYN[w] || null);
const asGesture = w => (REPLY_GESTURES.includes(w) ? w : GEST_SYN[w] || null);

// The face in a tag's words: { expr, gesture } (either may be null), or null when none.
export function readTag(content) {
  const words = String(content ?? '').toLowerCase().replace(/[^a-z\s-]/g, ' ').split(/[\s]+/).filter(Boolean)
    .flatMap(w => (w === 'look-around' ? [w] : w.split('-')));
  if (!words.length || words.length > 4) return null;
  let expr = null, gesture = null;
  for (let i = 0; i < words.length; i++) {
    if (!gesture && /^look(s|ing)?$/.test(words[i]) && words[i + 1] === 'around') { gesture = 'look-around'; i++; continue; }
    if (words[i] === 'look-around' && !gesture) { gesture = 'look-around'; continue; }
    const e = asExpr(words[i]);
    if (e && !expr) { expr = e; continue; }
    const g = asGesture(words[i]);
    if (g && !gesture) { gesture = g; continue; }
  }
  return expr || gesture ? { expr, gesture } : null;
}

const ABBREV = /(?:^|\s)(?:mr|mrs|ms|dr|st|vs|etc|e\.g|i\.e|approx|no|rs|inr)\.$/i;

// Markdown, links and XML out; [tags] stay.
export function stripMarkup(text) {
  return String(text ?? '')
    .replace(/```[\s\S]*?(```|$)/g, ' ')
    .replace(/!?\[([^\]\n]*)\]\([^)\n]*\)/g, '$1')
    .replace(/<\/?[A-Za-z][^<>]{0,200}>/g, ' ')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*(?:[-*•+]|\d+[.)])\s+/gm, '')
    .replace(/[*`~]+/g, '')
    .replace(/(^|[\s(])_+|_+(?=[\s).,!?:;]|$)/g, '$1');
}

const TAG_RE = /\[([^[\]\n]{1,40})\]/g;
const MARK = '\u0001';

// Split text into sentences; while streaming, the unfinished last one is left out.
function sentencesOf(text, done) {
  const out = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\n') { out.push(text.slice(start, i)); start = i + 1; continue; }
    if (!'.!?…'.includes(c)) continue;
    let j = i + 1;
    while (j < text.length && '.!?…"\')”’'.includes(text[j])) j++;
    if (j >= text.length) break;                       // the next character decides: wait for it
    if (!/\s/.test(text[j])) continue;                // 1.5, e.g.x
    if (c === '.' && ABBREV.test(text.slice(Math.max(0, i - 8), i + 1))) continue;
    out.push(text.slice(start, j));
    start = j;
    i = j - 1;
  }
  if (done) out.push(text.slice(start));
  return out;
}

// The reply so far: { face, sentences: [{ text, face? }], complete }.
// face is null until the first words arrive; without a tag it is the fallback
// face, marked fallback: true. At most two tags count; the rest are dropped.
export function parseReply(full, { done = false, fallback = null } = {}) {
  let text = String(full ?? '');
  if (!done) {
    const open = text.lastIndexOf('[');
    if (open !== -1 && text.indexOf(']', open) === -1) text = text.slice(0, open);
  }
  text = stripMarkup(text);
  const fb = { expr: fallback?.expr || 'neutral', gesture: fallback?.gesture ?? null, fallback: true };

  let face = null, body = text, tags = 0;
  const lead = text.match(/^\s*\[([^[\]\n]{1,40})\]/);
  if (lead) {
    const f = readTag(lead[1]);
    face = f ? { expr: f.expr || fb.expr, gesture: f.gesture } : fb;
    if (f) tags = 1;
    body = text.slice(lead[0].length);
  } else if (text.trim()) {
    face = fb;
  }

  // Later tags: the first one opens its sentence with a new face; the rest go.
  const faces = [];
  body = body.replace(TAG_RE, (_, inner) => {
    const f = readTag(inner);
    if (!f || tags >= 2) return ' ';
    tags++;
    faces.push(f);
    return MARK + (faces.length - 1) + MARK;
  });

  const sentences = [];
  for (const raw of sentencesOf(body, done)) {
    let f;
    const clean = raw.replace(new RegExp(`${MARK}(\\d+)${MARK}`, 'g'), (_, k) => { f = f || faces[Number(k)]; return ' '; })
      .replace(/\s+/g, ' ').replace(/\s+([,.!?;:])/g, '$1').trim();
    if (!clean || !/[\p{L}\p{N}]/u.test(clean)) continue;
    sentences.push(f ? { text: clean, face: { expr: f.expr, gesture: f.gesture } } : { text: clean });
  }
  return { face, sentences, complete: !!done };
}

// The face Flo may really make: no "excited" twice in 10 minutes unless a
// milestone, "sleepy" only in quiet hours or after good night, "love" only
// after the owner was affectionate.
export function policyFace(face, { ownerMood = null, quietHours = false, lastExcitedAt = null, milestone = false, now = Date.now() } = {}) {
  let expr = face?.expr || 'neutral';
  const gesture = face?.gesture ?? null;
  const t = new Date(now).getTime();
  if (expr === 'excited' && !milestone && lastExcitedAt != null && t - new Date(lastExcitedAt).getTime() < 600000) expr = 'happy';
  if (expr === 'sleepy' && !quietHours && !['bye', 'goodnight'].includes(ownerMood)) expr = 'neutral';
  if (expr === 'love' && !['love', 'praise'].includes(ownerMood)) expr = 'happy';
  return { expr, gesture };
}

// ---- numbers as words --------------------------------------------------------------------
const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen',
  'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const under100 = n => (n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : ''));
const under1000 = n => [n >= 100 ? `${ONES[Math.floor(n / 100)]} hundred` : '', n % 100 ? under100(n % 100) : ''].filter(Boolean).join(' ');

// Indian English: 145300 → "one lakh forty-five thousand three hundred".
export function numberWords(n) {
  const x = Number(n);
  if (!Number.isFinite(x)) return '';
  if (x < 0) return `minus ${numberWords(-x)}`;
  if (!Number.isInteger(x)) {
    const [i, d] = String(x).split('.');
    return `${numberWords(Number(i))} point ${[...(d || '')].map(c => ONES[Number(c)]).join(' ')}`;
  }
  if (x === 0) return 'zero';
  let r = x;
  const crore = Math.floor(r / 1e7); r %= 1e7;
  const lakh = Math.floor(r / 1e5); r %= 1e5;
  const thousand = Math.floor(r / 1e3); r %= 1e3;
  return [crore ? `${numberWords(crore)} crore` : '', lakh ? `${under100(lakh)} lakh` : '', thousand ? `${under100(thousand)} thousand` : '', r ? under1000(r) : '']
    .filter(Boolean).join(' ');
}

const ORDINAL = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' };
function ordinalWords(n) {
  const w = numberWords(n);
  const m = w.match(/(.*?)([a-z]+)$/);
  const [, head, last] = m;
  if (ORDINAL[last]) return head + ORDINAL[last];
  if (last.endsWith('y')) return `${head}${last.slice(0, -1)}ieth`;
  return `${w}th`;
}
function yearWords(y) {
  if (y >= 2000 && y < 2010) return numberWords(y);
  const hi = Math.floor(y / 100), lo = y % 100;
  return `${under100(hi)} ${lo === 0 ? 'hundred' : lo < 10 ? `oh ${ONES[lo]}` : under100(lo)}`;
}
const NUM = String.raw`\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|\d+(?:\.\d+)?`;
const MONTH_NAME = String.raw`January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec`;
const toNum = s => Number(String(s).replace(/,/g, ''));
const UNIT_WORD = u => ({ k: 'thousand', thousand: 'thousand', l: 'lakh', lakh: 'lakh', lakhs: 'lakh', cr: 'crore', crore: 'crore', crores: 'crore' }[u.toLowerCase()]);
const EMOJI = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{FE0F}\u{200D}]/gu;
const MONEY_AFTER = String.raw`(?!\s*(?:rupees?|orders?|%|percent|per cent|thousand|lakhs?|crores?|k\b))`;

// A sentence as a voice should read it: no tags, no markdown, every number in words.
export function speechText(text) {
  let s = stripMarkup(String(text ?? ''));
  s = s.replace(/\[[^[\]]{0,40}\]/g, ' ').replace(EMOJI, ' ');
  s = s.replace(/\b24\s*(?:x|×|\/)\s*7\b/gi, 'twenty-four by seven');
  s = s.replace(/\b(ending(?:\s+in|\s+with)?)\s+#?([A-Za-z0-9]{1,6})\b/gi,
    (_, w, ref) => `${w} ${[...ref].map(c => (/\d/.test(c) ? ONES[Number(c)] : c.toUpperCase())).join(' ')}`);
  s = s.replace(new RegExp(String.raw`(?:₹|\bRs\.?|\bINR)\s*(${NUM})\s*(k|L|Cr|thousand|lakhs?|crores?)?(?![A-Za-z])(\s*rupees?\b)?`, 'gi'),
    (_, n, u) => `${numberWords(toNum(n))}${u ? ` ${UNIT_WORD(u)}` : ''} rupees`);
  s = s.replace(new RegExp(String.raw`\b(${NUM})\s*(k|L|Cr)\b`, 'g'), (_, n, u) => `${numberWords(toNum(n))} ${UNIT_WORD(u)}`);
  s = s.replace(new RegExp(String.raw`(${NUM})\s*%`, 'g'), (_, n) => `${numberWords(toNum(n))} percent`);
  s = s.replace(/\b(\d{1,2}):(\d{2})(?:\s*([AaPp])\.?\s*[Mm](\.?)(?![A-Za-z]))?/g, (all, h, m, ap, dot, at, str) => {
    const mm = Number(m);
    const mins = mm === 0 ? (ap ? '' : " o'clock") : mm < 10 ? ` oh ${ONES[mm]}` : ` ${under100(mm)}`;
    const end = dot && !str.slice(at + all.length).trim() ? '.' : '';
    return `${numberWords(Number(h))}${mins}${ap ? ` ${ap.toUpperCase()}M` : ''}${end}`;
  });
  s = s.replace(/\b(\d{1,2})\s*([AaPp])\.?[Mm](\.?)(?![A-Za-z])/g,
    (m, h, ap, dot, at, all) => `${numberWords(Number(h))} ${ap.toUpperCase()}M${dot && !all.slice(at + m.length).trim() ? '.' : ''}`);
  s = s.replace(new RegExp(String.raw`\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(${MONTH_NAME})\b`, 'gi'), (_, d, m) => `${ordinalWords(Number(d))} ${m}`)
    .replace(new RegExp(String.raw`\b(${MONTH_NAME})\s+(\d{1,2})(?:st|nd|rd|th)?\b(?!\s*(?:rupees?|orders?|%|percent))`, 'gi'), (_, m, d) => `${m} ${ordinalWords(Number(d))}`);
  s = s.replace(/\b(\d+)(?:st|nd|rd|th)\b/gi, (_, n) => ordinalWords(Number(n)));
  s = s.replace(new RegExp(String.raw`(?<![\d,.])\b(19\d{2}|20\d{2})\b(?![,.]\d)${MONEY_AFTER}`, 'g'), (_, y) => yearWords(Number(y)));
  s = s.replace(new RegExp(String.raw`(?<![\d,.])\b(\d{5,})\b(?![,.]\d)${MONEY_AFTER}`, 'g'), (_, d) => [...d].map(c => ONES[Number(c)]).join(' '));
  s = s.replace(new RegExp(NUM, 'g'), n => numberWords(toNum(n)));
  return s.replace(/\s+([,.!?;:])/g, '$1').replace(/\s+/g, ' ').trim();
}

// ---- grounding -----------------------------------------------------------------------------
const AMOUNT_KEY = /^(value|order_value|amount|goal|left|sum|total|value_rupees)$|_value$|_rupees$/i;
const COUNT_KEY = /^(orders|count)$|_orders$|_count$/i;
const PCT_KEY = /pct|percent/i;
const REF_KEY = /^(ref4|order_ref|ref)$/i;

// The numbers Flo may say: from the live note's data and the turn's tool results.
export function factsFrom(...objects) {
  const facts = { amounts: new Set(), counts: new Set(), percents: new Set(), refs: new Set() };
  const walk = (x, key, depth) => {
    if (depth > 8 || x == null) return;
    if (typeof x === 'string') {
      if (key && REF_KEY.test(key)) { const r = x.trim().slice(-4).toUpperCase(); if (r) facts.refs.add(r); return; }
      if (/^\s*[[{]/.test(x)) { try { walk(JSON.parse(x), key, depth + 1); } catch { /* not JSON */ } }
      return;
    }
    if (typeof x === 'number') {
      if (!Number.isFinite(x) || !key) return;
      if (PCT_KEY.test(key)) facts.percents.add(x);
      else if (COUNT_KEY.test(key)) facts.counts.add(x);
      else if (AMOUNT_KEY.test(key)) facts.amounts.add(x);
      return;
    }
    if (Array.isArray(x)) { for (const v of x) walk(v, key, depth + 1); return; }
    if (typeof x === 'object') for (const [k, v] of Object.entries(x)) walk(v, k, depth + 1);
  };
  for (const o of objects) walk(o, null, 0);
  return facts;
}

const MONTH = String.raw`(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)`;
const UNIT = String.raw`(?:k|thousand|lakhs?|lacs?|crores?|cr)`;
const AMOUNT = String.raw`(?:${NUM})(?:\s*${UNIT}\b)?(?:\s+(?:and\s+)?(?:${NUM})\s*${UNIT}\b)*(?:\s+(?:and\s+)?(?:${NUM}))?`;
const SMALL_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const DURATION = /^\s*(?:more\s+|extra\s+)?(?:minutes?|mins?|hours?|hrs?|days?|seconds?|secs?|weeks?|months?|years?)\b/i;

// Does a sentence only say numbers Flo knows? { ok, bad: [the parts that are not] }.
export function groundSentence(text, facts) {
  const f = facts || factsFrom();
  const bad = [];
  let s = ` ${stripMarkup(String(text ?? '')).replace(/\[[^[\]]{0,40}\]/g, ' ')} `;
  const cut = (re, check) => { s = s.replace(re, (...m) => { if (!check(...m)) bad.push(m[0].trim()); return ' '; }); };
  const amountKnown = v => v != null && [...f.amounts].some(a => Math.round(a) === v || parseRupees(spokenRupees(a)) === v);

  // Not facts: clock times, dates, years, the helpline, 24x7.
  s = s.replace(/\b\d{1,2}:\d{2}(?:\s*[ap]\.?m\.?)?/gi, ' ').replace(/\b\d{1,2}\s*[ap]\.?m\.?(?![a-z])/gi, ' ');
  s = s.replace(new RegExp(String.raw`\b\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?${MONTH}\b`, 'gi'), ' ')
    .replace(new RegExp(String.raw`\b${MONTH}\s+\d{1,2}(?:st|nd|rd|th)?\b`, 'gi'), ' ');
  s = s.replace(new RegExp(String.raw`(?<![\d,.₹])\b(?:19\d{2}|20\d{2}|2100)\b(?![,.]\d)${MONEY_AFTER}`, 'gi'), ' ');
  s = s.replace(/\b14416\b/g, ' ').replace(/\b24\s*(?:x|×|\/)\s*7\b/gi, ' ');

  cut(/\bending(?:\s+in|\s+with)?\s+#?([A-Za-z0-9]{1,6})\b/gi, (_, r) => f.refs.has(r.slice(-4).toUpperCase()));
  cut(new RegExp(String.raw`(${NUM})\s*(?:%|percent\b|per cent\b)`, 'gi'),
    (_, p) => [...f.percents].some(x => Math.abs(Math.abs(x) - toNum(p)) <= 1));
  cut(new RegExp(String.raw`(?:₹|\brs\.?|\binr\b)\s*(${AMOUNT})(?:\s*rupees?\b)?`, 'gi'), (_, a) => amountKnown(parseRupees(a)));
  cut(new RegExp(String.raw`\b(${AMOUNT})\s*rupees?\b`, 'gi'), (_, a) => amountKnown(parseRupees(a)));
  cut(new RegExp(String.raw`\b((?:${NUM})\s*${UNIT}\b(?:\s+(?:and\s+)?(?:${NUM})\s*${UNIT}\b)*)`, 'gi'), (_, a) => amountKnown(parseRupees(a)));
  cut(new RegExp(String.raw`\b(${NUM}|${Object.keys(SMALL_WORDS).join('|')})\s+(?:new\s+|more\s+|late\s+|fresh\s+)?orders?\b`, 'gi'),
    (_, n) => f.counts.has(SMALL_WORDS[n.toLowerCase()] ?? toNum(n)));

  // Any other number of 10 or more must be one Flo knows (durations aside).
  s.replace(new RegExp(NUM, 'g'), (n, at) => {
    const v = toNum(n);
    if (v < 10 || DURATION.test(s.slice(at + n.length))) return n;
    const known = amountKnown(Math.round(v)) || f.counts.has(v) || [...f.percents].some(x => Math.abs(Math.abs(x) - v) <= 1);
    if (!known) bad.push(n);
    return n;
  });
  return { ok: bad.length === 0, bad };
}
