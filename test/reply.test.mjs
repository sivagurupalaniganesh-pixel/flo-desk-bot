// What the AI writes, made safe to show, to say and to trust (shared/reply.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseReply, readTag, policyFace, numberWords, speechText, factsFrom, groundSentence, REPLY_EXPRESSIONS, REPLY_GESTURES } from '../shared/reply.js';
import { EXPRESSION_NAMES, GESTURES } from '../shared/face.js';
import { PERSONA } from '../shared/persona.js';

test('every face and gesture a reply may name is one the face can make, and the persona lists them all', () => {
  for (const e of REPLY_EXPRESSIONS) { assert.ok(EXPRESSION_NAMES.includes(e), e); assert.match(PERSONA, new RegExp(`\\b${e}\\b`)); }
  for (const g of REPLY_GESTURES) { assert.ok(GESTURES.includes(g), g); assert.match(PERSONA, new RegExp(`\\b${g}\\b`)); }
});

test('tags: names, synonyms, two words, nonsense', () => {
  assert.deepEqual(readTag('happy'), { expr: 'happy', gesture: null });
  assert.deepEqual(readTag('happy nod'), { expr: 'happy', gesture: 'nod' });
  assert.deepEqual(readTag('Smiling, nods'), { expr: 'happy', gesture: 'nod' });
  assert.deepEqual(readTag('caring look around'), { expr: 'caring', gesture: 'look-around' });
  assert.deepEqual(readTag('look-around'), { expr: null, gesture: 'look-around' });
  assert.deepEqual(readTag('thinking'), { expr: 'focused', gesture: null });
  assert.equal(readTag('number'), null);
  assert.equal(readTag(''), null);
});

test('streaming: a tag still arriving is held back, and so is an unfinished sentence', () => {
  assert.deepEqual(parseReply(''), { face: null, sentences: [], complete: false });
  assert.deepEqual(parseReply('[hap'), { face: null, sentences: [], complete: false });
  assert.deepEqual(parseReply('[happy nod]'), { face: { expr: 'happy', gesture: 'nod' }, sentences: [], complete: false });
  assert.deepEqual(parseReply('[happy nod] Nice! We made 1.').sentences, [{ text: 'Nice!' }], '"1." may be 1.5');
  const r = parseReply('[happy nod] Nice! We made 1.5 lakh today. [caring] Take a break');
  assert.deepEqual(r.sentences, [{ text: 'Nice!' }, { text: 'We made 1.5 lakh today.' }]);
  const done = parseReply('[happy nod] Nice! We made 1.5 lakh today. [caring] Take a break', { done: true });
  assert.deepEqual(done.sentences.at(-1), { text: 'Take a break', face: { expr: 'caring', gesture: null } });
  assert.equal(done.complete, true);
  assert.deepEqual(parseReply('[happy] Bye now. [sa').sentences, [{ text: 'Bye now.' }]);
});

test('no tag: the fallback face; at most two tags; markdown and XML out', () => {
  const r = parseReply('No tag here. **Bold**, a [link](https://x.y) and <b>xml</b>. More [smiling] [sad] [proud] text.', { done: true, fallback: { expr: 'happy' } });
  assert.deepEqual(r.face, { expr: 'happy', gesture: null, fallback: true });
  assert.deepEqual(r.sentences, [{ text: 'No tag here.' }, { text: 'Bold, a link and xml.' }, { text: 'More text.', face: { expr: 'happy', gesture: null } }]);
  assert.deepEqual(parseReply('[nonsense] Hi.', { done: true }).face, { expr: 'neutral', gesture: null, fallback: true });
  assert.deepEqual(parseReply('[nod] Yes.', { done: true, fallback: { expr: 'focused' } }).face, { expr: 'focused', gesture: 'nod' });
  const three = parseReply('[happy] One. [sad] Two. [proud] Three.', { done: true });
  assert.deepEqual(three.sentences.map(s => s.face?.expr ?? null), [null, 'sad', null]);
  assert.deepEqual(parseReply('[happy] Hi Mr. Rao. All good.', { done: true }).sentences.length, 2);
  assert.deepEqual(parseReply('# Title\n- one\n- two', { done: true }).sentences.map(s => s.text), ['Title', 'one', 'two']);
});

test('the face Flo may really make', () => {
  const now = Date.parse('2026-12-08T10:30:00Z');
  assert.deepEqual(policyFace({ expr: 'excited', gesture: 'bounce' }, { lastExcitedAt: now - 5 * 60_000, now }), { expr: 'happy', gesture: 'bounce' });
  assert.equal(policyFace({ expr: 'excited' }, { lastExcitedAt: now - 5 * 60_000, milestone: true, now }).expr, 'excited');
  assert.equal(policyFace({ expr: 'excited' }, { lastExcitedAt: now - 11 * 60_000, now }).expr, 'excited');
  assert.equal(policyFace({ expr: 'sleepy' }, { now }).expr, 'neutral');
  assert.equal(policyFace({ expr: 'sleepy' }, { quietHours: true, now }).expr, 'sleepy');
  assert.equal(policyFace({ expr: 'sleepy' }, { ownerMood: 'bye', now }).expr, 'sleepy');
  assert.equal(policyFace({ expr: 'love' }, { now }).expr, 'happy');
  assert.equal(policyFace({ expr: 'love' }, { ownerMood: 'love', now }).expr, 'love');
  assert.deepEqual(policyFace(null), { expr: 'neutral', gesture: null });
});

test('numbers in Indian English words', () => {
  const cases = [[0, 'zero'], [7, 'seven'], [21, 'twenty-one'], [100, 'one hundred'], [999, 'nine hundred ninety-nine'],
    [1000, 'one thousand'], [41870, 'forty-one thousand eight hundred seventy'], [145300, 'one lakh forty-five thousand three hundred'],
    [1000000, 'ten lakh'], [25000000, 'two crore fifty lakh'], [1000000000, 'one hundred crore'], [2.4, 'two point four'], [-5, 'minus five']];
  for (const [n, w] of cases) assert.equal(numberWords(n), w, String(n));
});

test('speech: every number in words, tags and placeholders gone', () => {
  const cases = [
    ["[happy] Today: 23 orders, ₹41,870. That's 19% ahead.", "Today: twenty-three orders, forty-one thousand eight hundred seventy rupees. That's nineteen percent ahead."],
    ['Last one ending 4821 at 4:05 PM, 1,899 rupees.', 'Last one ending four eight two one at four oh five PM, one thousand eight hundred ninety-nine rupees.'],
    ['Call Tele-MANAS on 14416, free 24x7.', 'Call Tele-MANAS on one four four one six, free twenty-four by seven.'],
    ["Your sister's wedding is on 20 December 2026.", "Your sister's wedding is on twentieth December twenty twenty-six."],
    ['We did 1 lakh 12 thousand rupees and 2.4 crore rupees.', 'We did one lakh twelve thousand rupees and two point four crore rupees.'],
    ['₹94.9k today, ₹12.4L this month!', 'ninety-four point nine thousand rupees today, twelve point four lakh rupees this month!'],
    ['Back by 6:30 PM.', 'Back by six thirty PM.'],
    ['Your number is [number], email [email].', 'Your number is, email.'],
    ['Done 🎉 in 2000 rupees.', 'Done in two thousand rupees.'],
    ['ending OD12', 'ending O D one two'],
    ['**Nice**, _really_ nice.', 'Nice, really nice.'],
  ];
  for (const [t, want] of cases) assert.equal(speechText(t), want, t);
  assert.doesNotMatch(speechText('[proud wink] ₹1,23,456 from 1,234 orders at 11:59 pm on 31 Dec 2099'), /\d/);
});

const FACTS = factsFrom(
  { summary: { orders: 23, value: 41870, byChannel: { shopify: { orders: 9, value: 17450 } }, deltaPct: 18.9, yesterday: { orders: 41, value: 72000 } },
    goal: { value: 60000, done_pct: 70, left: 18130 }, latest: [{ order_value: 1899, ref4: '4821' }, { order_value: 64900, order_ref: 'OD-7712' }] },
  JSON.stringify({ goal: 150000, goal_spoken: '1 lakh 50 thousand rupees', done_pct: 28 }),
);

test('facts: amounts, counts, percents and references from the note and tool results', () => {
  assert.deepEqual([...FACTS.amounts].sort((a, b) => a - b), [1899, 17450, 18130, 41870, 60000, 64900, 72000, 150000]);
  assert.deepEqual([...FACTS.counts].sort((a, b) => a - b), [9, 23, 41]);
  assert.deepEqual([...FACTS.percents].sort((a, b) => a - b), [18.9, 28, 70]);
  assert.deepEqual([...FACTS.refs].sort(), ['4821', '7712']);
});

test('grounding: only numbers Flo knows', () => {
  const ok = ['Today: 23 orders, 41,870 rupees.', "That's 19 percent ahead.", 'Only 18,130 rupees to go!', 'The last one ending 4821.',
    'Yesterday was 72 thousand rupees.', '₹1,899 from Shopify.', 'Goal: 1 lakh 50 thousand rupees.', 'That was 64,900 rupees, ending 7712.',
    'At 4:05 PM on 8 December 2026, call 14416, open 24x7.', 'In 30 minutes.', 'Back in 2 hours.', 'Top 3 tips.', 'We are at 70% of the goal.',
    'Nine orders on Shopify.'];
  for (const t of ok) assert.deepEqual(groundSentence(t, FACTS), { ok: true, bad: [] }, t);
  const bad = [['We did 42 thousand rupees.', ['42 thousand rupees']], ['You need 18,000 rupees.', ['18,000 rupees']], ['The last one ending 9999.', ['ending 9999']],
    ['We had 24 orders.', ['24 orders']], ["That's 12 more than yesterday.", ['12']], ['We have 5 orders.', ['5 orders']], ['Five orders so far.', ['Five orders']],
    ['₹2,000 from Shopify.', ['₹2,000']], ['2000 rupees from Shopify.', ['2000 rupees']], ['1 lakh rupees!', ['1 lakh rupees']], ['Up 35 percent.', ['35 percent']],
    ['About 50k today.', ['50k']], ['₹41.9k so far.', ['₹41.9k']]];
  for (const [t, parts] of bad) assert.deepEqual(groundSentence(t, FACTS), { ok: false, bad: parts }, t);
  assert.equal(groundSentence('Up 18 percent.', FACTS).ok, true, 'within 1 of 18.9');
  assert.equal(groundSentence('Up 20 percent.', FACTS).ok, false, 'more than 1 from 18.9');
  assert.equal(groundSentence('We did 23 orders.', factsFrom()).ok, false, 'no facts, no numbers');
});
