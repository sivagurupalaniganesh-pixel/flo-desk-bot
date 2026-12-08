// Flo's rules (shared/logic.js) and the pure parts of its face (shared/face.js):
// what counts as a sale, today against yesterday, what Flo says, which
// questions it answers itself, touches, presence and quiet hours. The bot's
// firmware follows the same rules, so these are its tests too.
//
// Pure functions only: no browser, no network. Fixed times (India time), so it
// passes at any hour. Orders are synthetic.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as L from '../shared/logic.js';
import { SIZE, EXPRESSIONS, EXPRESSION_NAMES, GESTURES, faceFor, mixFace, approach, gestureAt, zoneAt } from '../shared/face.js';

const t = (name, fn) => test(name, () => { fn(); });
const at = s => new Date(s);
const NOW = at('2026-12-08T10:30:00Z');            // Tue 8 Dec, 4:00 PM in India
const o = (id, channel, value, date, payment_method = 'prepaid', extra = {}) =>
  ({ id, order_ref: `#${id}`, shop_id: 's1', channel, order_value: value, order_date: date, created_at: date, payment_method, ...extra });

const ROWS = [
  o(1, 'shopify', 1299, '2026-12-08T03:00:00Z'),                     // 8:30 AM
  o(2, 'amazon', 899, '2026-12-08T05:00:00Z', null),                  // no payment method: still a sale off Shopify
  o(3, 'flipkart', 649, '2026-12-08T09:45:00Z', 'COD'),               // 3:15 PM, the last one
  o(4, 'shopify', 1899, '2026-12-08T06:00:00Z', 'manual'),            // an exchange draft
  o(5, 'shopify', 500, '2026-12-08T06:10:00Z', null),                 // Shopify, unknown payment: a draft
  o(6, 'shopify', 100, '2026-12-08T06:00:00Z', 'Manual'),             // not 'manual': the report counts it, so do we
  o(7, 'b2b', 36000, '2026-12-08T07:00:00Z'),                         // wholesale: not a channel sale
  o(1, 'shopify', 1299, '2026-12-08T03:00:00Z'),                      // the same order twice
  o(8, 'shopify', 500, '2026-12-07T18:30:00Z'),                       // 12:00 AM on the 8th in India
  o(9, 'shopify', 1000, '2026-12-07T18:29:59Z'),                      // 11:59 PM on the 7th
  o(10, 'amazon', 2000, '2026-12-07T04:30:00Z'),                      // 10:00 AM yesterday
  o(11, 'flipkart', 700, '2026-12-07T10:30:00Z'),                     // 4:00 PM yesterday: up to this minute
  o(12, 'flipkart', 300, '2026-12-07T10:31:00Z'),                     // 4:01 PM yesterday: after it
  o(13, 'shopify', 5000, '2026-12-05T08:00:00Z'),                     // three days ago
];
const S = L.summarise(ROWS, NOW);

// ---- days and sales ----------------------------------------------------------------
t('India days, minutes and day starts', () => {
  assert.equal(L.istDay(at('2026-12-07T18:29:59Z')), '2026-12-07');
  assert.equal(L.istDay(at('2026-12-07T18:30:00Z')), '2026-12-08');
  assert.equal(L.istMinutes(NOW), 16 * 60);
  assert.equal(L.istMinutes(at('2026-12-07T18:30:00Z')), 0);
  assert.equal(L.addDays('2026-01-01', -1), '2025-12-31');
  assert.equal(L.addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(L.dayStartIso('2026-12-08'), '2026-12-07T18:30:00.000Z');
});

t("a sale is the morning report's: three channels, Shopify drafts left out, exactly as the SQL compares", () => {
  assert.equal(L.countsAsSale(o(1, 'shopify', 1, 'x')), true);
  assert.equal(L.countsAsSale(o(1, 'shopify', 1, 'x', 'manual')), false);
  assert.equal(L.countsAsSale(o(1, 'shopify', 1, 'x', 'unknown')), false);
  assert.equal(L.countsAsSale(o(1, 'shopify', 1, 'x', null)), false);
  assert.equal(L.countsAsSale(o(1, 'shopify', 1, 'x', 'Manual')), true);
  assert.equal(L.countsAsSale(o(1, 'amazon', 1, 'x', null)), true);
  assert.equal(L.countsAsSale(o(1, 'flipkart', 1, 'x', 'manual')), true);
  assert.equal(L.countsAsSale(o(1, 'b2b', 1, 'x')), false);
  assert.equal(L.countsAsSale(null), false);
});

t('today, by channel, yesterday up to this minute, and the change', () => {
  assert.equal(S.day, '2026-12-08');
  assert.equal(S.orders, 5);
  assert.equal(S.value, 1299 + 899 + 649 + 100 + 500);
  assert.deepEqual(S.byChannel, { shopify: { orders: 3, value: 1899 }, amazon: { orders: 1, value: 899 }, flipkart: { orders: 1, value: 649 } });
  assert.deepEqual(S.yesterday, { orders: 4, value: 4000 });
  assert.deepEqual(S.yesterdaySoFar, { orders: 2, value: 2700 });
  assert.equal(S.deltaPct, 27.7);
  assert.equal(S.last.id, 3);
  const empty = L.summarise([], NOW);
  assert.equal(empty.orders, 0);
  assert.equal(empty.deltaPct, null);
  assert.equal(empty.last, null);
});

// ---- money and words -------------------------------------------------------------------
t('money on screen and money said out loud', () => {
  assert.equal(L.inrShort(935), '₹935');
  assert.equal(L.inrShort(94900), '₹94.9k');
  assert.equal(L.inrShort(1240000), '₹12.4L');
  assert.equal(L.inrShort(12400000), '₹1.24Cr');
  assert.equal(L.inrFull(1234567), '₹12,34,567');
  assert.equal(L.spokenRupees(1), '1 rupee');
  assert.equal(L.spokenRupees(1299), '1,299 rupees');
  assert.equal(L.spokenRupees(18000), '18 thousand rupees');
  assert.equal(L.spokenRupees(100000), '1 lakh rupees');
  assert.equal(L.spokenRupees(145000), '1 lakh 45 thousand rupees');
  assert.equal(L.spokenRupees(199600), '2 lakh rupees');
  assert.equal(L.spokenRupees(24000000), '2.4 crore rupees');
  assert.equal(L.plural(1, 'order'), '1 order');
  assert.equal(L.plural(1200, 'order'), '1,200 orders');
});

t('times, greetings and how long ago', () => {
  assert.equal(L.timeText(NOW), '4:00 PM');
  assert.equal(L.timeText(at('2026-12-08T04:05:00Z')), '9:35 AM');
  assert.equal(L.dateText(NOW), 'Tue 8 Dec');
  assert.equal(L.greeting(at('2026-12-08T03:00:00Z')), 'Good morning');
  assert.equal(L.greeting(NOW), 'Good afternoon');
  assert.equal(L.greeting(at('2026-12-08T12:00:00Z')), 'Good evening');
  assert.equal(L.agoWords(at('2026-12-08T10:29:40Z'), NOW), 'just now');
  assert.equal(L.agoWords(at('2026-12-08T09:45:00Z'), NOW), '45 minutes ago');
  assert.equal(L.agoWords(at('2026-12-08T07:30:00Z'), NOW), '3 hours ago');
});

// ---- what Flo says about orders ----------------------------------------------------------
t('a new order: the first of the day is called out; later ones carry the day so far', () => {
  const first = L.summarise([ROWS[1]], NOW);
  assert.equal(L.newOrderSpeech(ROWS[1], first), 'First order of the day, from Amazon! 899 rupees.');
  const line = L.newOrderSpeech(ROWS[2], S);
  assert.match(line, /^(New Flipkart order!|Cha-ching! A Flipkart order\.|Another one from Flipkart!|Order in from Flipkart!) 649 rupees\. That's 5 orders today, 3,447 rupees\.$/);
  assert.equal(L.newOrderSpeech(ROWS[2], S), line, 'the same order is always said the same way');
  assert.equal(L.burstSpeech([ROWS[0], ROWS[1], ROWS[2]], S), "3 new orders! 2,847 rupees together. That's 5 orders today, 3,447 rupees.");
  const card = L.orderCard(ROWS[2], S, 'Second Brand');
  assert.equal(card.kicker, 'Flipkart order');
  assert.deepEqual(card.kickerColor, L.CHANNELS.flipkart.colour);
  assert.equal(card.amount, 649);
  assert.equal(card.amountText, '₹649');
  assert.equal(card.line, 'Today ₹3.4k · 5 orders');
  assert.equal(card.line2, 'Second Brand');
});

t('marks: the goal beats yesterday beats a round number beats an order count; one per change', () => {
  const s = (value, orders, y = 0, day = 'D') => ({ day, value, orders, yesterday: { value: y } });
  assert.equal(L.milestone(s(9000, 9, 10000), s(10500, 10, 10000), 10000).kind, 'goal');
  assert.equal(L.milestone(s(9000, 9, 10000), s(10500, 10, 10000)).kind, 'beat-yesterday');
  const v = L.milestone(s(9000, 9, 50000), s(10500, 10, 50000));
  assert.equal(v.kind, 'value');
  assert.equal(v.mark, 10000);
  assert.equal(v.say, 'We just crossed 10 thousand rupees today!');
  assert.equal(L.milestone(s(4000, 9), s(26000, 12)).mark, 25000, 'several marks at once: the biggest');
  assert.equal(L.milestone(s(4000, 24), s(4100, 25)).say, "That's 25 orders today!");
  assert.equal(L.milestone(s(4000, 24), s(4100, 24)), null);
  assert.equal(L.milestone(s(9000, 9, 0, 'D1'), s(10500, 10, 0, 'D2')), null, 'a new day is not a mark');
  assert.equal(L.milestone(s(10500, 10, 10000), s(11000, 11, 10000)), null, 'yesterday already beaten');
  assert.deepEqual(L.goalFor(S, 5000), { value: 5000, kind: 'set' });
  assert.deepEqual(L.goalFor(S, 0), { value: 4000, kind: 'yesterday' });
  assert.equal(L.goalFor(L.summarise([], NOW), 0), null);
});

// ---- understanding what was said --------------------------------------------------------
t('the name is dropped, however speech-to-text spells it', () => {
  assert.equal(L.cleanHeard('Hey Flo, how much did we sell?'), 'how much did we sell');
  assert.equal(L.cleanHeard('OK floor what’s the time'), "what's the time");
  assert.equal(L.cleanHeard('flow'), '');
  assert.equal(L.cleanHeard('overflow of orders'), 'overflow of orders');
});

t('moods from words', () => {
  assert.equal(L.readMood("I'm so tired"), 'tired');
  assert.equal(L.readMood('good job flo'), 'praise');
  assert.equal(L.readMood('thank you'), 'thanks');
  assert.equal(L.readMood('love you'), 'love');
  assert.equal(L.readMood('hello'), 'greeting');
  assert.equal(L.readMood('how much did we sell'), null);
  assert.equal(L.readMood(''), null);
});

const ask = (q, extra = {}) => L.localReply(q, { summary: S, now: NOW, ...extra });
t("only the name: a greeting, not an empty question for Flo's AI", () => {
  assert.equal(ask('Hey Flo').say, 'Good afternoon! What can I do for you?');
  assert.equal(ask('flow').expr, 'happy');
  assert.equal(ask(''), null);
  assert.equal(ask('   '), null);
});

t('commands', () => {
  assert.equal(ask('flo be quiet please').action, 'mute');
  assert.equal(ask('unmute').action, 'unmute', 'unmute is not mute');
  assert.equal(ask('you can talk now').action, 'unmute');
  assert.equal(ask('go to sleep').action, 'sleep');
  assert.equal(ask('good night flo').action, 'sleep', 'a command before a goodbye');
  assert.equal(ask('never mind').action, 'stop');
});

t("today's numbers, answered here for free", () => {
  assert.equal(ask('how much did we sell on Amazon').say, 'Amazon today: 1 order, 899 rupees.');
  assert.equal(ask('website sales today').say, 'Shopify today: 3 orders, 1,899 rupees.');
  assert.equal(ask('what did we sell yesterday').say, 'Yesterday: 4 orders, 4 thousand rupees.');
  assert.equal(ask('what was the last order').say, 'The last one was a Flipkart order, 649 rupees, 45 minutes ago.');
  assert.equal(ask('how are we doing').say, "Today: 5 orders, 3,447 rupees. That's 28 percent more than this time yesterday.");
  assert.equal(ask('how many orders today').say, '5 orders today: 3 Shopify, 1 Amazon, 1 Flipkart.');
  assert.equal(ask('how much money did we make').say, 'Today: 3,447 rupees from 5 orders.');
  assert.match(ask('how close are we to the goal').say, /no goal/);
  assert.equal(ask('how close are we to the goal', { goal: { value: 5000, kind: 'set' } }).say, "We're at 69 percent of today's goal, 5 thousand rupees.");
  assert.equal(ask('how much did we sell', { summary: L.summarise([], NOW) }).say, 'Today: 0 rupees from 0 orders.');
  assert.equal(ask('last order', { summary: L.summarise([], NOW) }).say, 'No orders yet today.');
});

t('small talk', () => {
  assert.equal(ask("what's the time").say, "It's 4:00 PM.");
  assert.equal(ask('what is the date').say, "It's Tuesday 8 December.");
  assert.match(ask('who are you').say, /^I'm Flo/);
  assert.match(ask('what can you do').say, /today's sales/);
  assert.equal(ask('how are you').gesture, 'bounce');
  assert.equal(ask('tell me a joke').gesture, 'giggle');
  assert.equal(ask('thank you').say, 'Anytime!');
  assert.equal(ask('good job flo').expr, 'proud');
  assert.equal(ask('hello').say, 'Good afternoon! 5 orders so far today.');
});

t('the face follows the mood, the answer stays the numbers', () => {
  const r = ask("I'm so tired, how are we doing");
  assert.equal(r.expr, 'caring');
  assert.match(r.say, /^Today: 5 orders/);
});

t("anything else goes on to Flo's AI", () => {
  assert.equal(ask("what's our best selling product"), null);
  assert.equal(ask('which product will run out first'), null);
  assert.equal(ask('draft a reply to the last return'), null);
});

// ---- touch --------------------------------------------------------------------------------
const pts = (...xy) => xy.map(([x, y, tt]) => ({ x, y, t: tt }));
t('what a touch was', () => {
  assert.equal(L.classifyTouch(pts([100, 100, 0], [102, 101, 120])).kind, 'tap');
  assert.equal(L.classifyTouch(pts([100, 100, 0], [102, 101, 600])).kind, 'hold');
  assert.equal(L.classifyTouch(pts([300, 200, 0], [250, 202, 60], [180, 205, 120])).kind, 'swipe-left');
  assert.equal(L.classifyTouch(pts([180, 200, 0], [300, 205, 120])).kind, 'swipe-right');
  assert.equal(L.classifyTouch(pts([233, 300, 0], [233, 200, 90])).kind, 'swipe-up');
  assert.equal(L.classifyTouch(pts([233, 120, 0], [233, 300, 150])).kind, 'swipe-down');
  assert.equal(L.classifyTouch(pts([180, 240, 0], [260, 240, 100], [190, 240, 200], [270, 240, 300], [200, 240, 400], [280, 240, 500])).kind, 'pet');
  assert.equal(L.classifyTouch(pts([100, 100, 0], [300, 300, 1500])).kind, 'drag', 'too slow for a swipe');
  assert.equal(L.classifyTouch([]).kind, 'none');
  assert.equal(L.isTickle([0, 300, 600, 900], 1000), true);
  assert.equal(L.isTickle([0, 300, 600], 1000), false);
  assert.equal(L.isTickle([0, 300, 600, 2000], 2100), false, 'only taps inside 1.6 s count');
});

t('how the face answers a touch', () => {
  assert.equal(L.touchReaction('tap', 'eye-right').gesture, 'wink');
  assert.equal(L.touchReaction('tap', 'eye-left').gesture, 'blink');
  assert.equal(L.touchReaction('tap', 'mouth').sound, 'giggle');
  assert.equal(L.touchReaction('tap', 'forehead').gesture, 'nod');
  assert.equal(L.touchReaction('tap', 'chin').gesture, 'bounce');
  assert.equal(L.touchReaction('double').action, 'today');
  assert.equal(L.touchReaction('pet').expr, 'love');
  assert.equal(L.touchReaction('tickle', 'face', 1).expr, 'dizzy');
  assert.equal(L.touchReaction('shake').say, 'Whoa! Easy, easy.');
  assert.equal(L.touchReaction('swipe-left').action, 'next');
  assert.equal(L.touchReaction('swipe-right').action, 'prev');
  assert.equal(L.touchReaction('swipe-down').action, 'mute');
  assert.deepEqual([L.touchReaction('swipe-up').action, L.touchReaction('swipe-up').say], ['unmute', "I'm back!"]);
  assert.equal(L.touchReaction('hold').action, 'listen');
  assert.equal(L.touchReaction('drag'), null);
});

t('the pages a swipe shows', () => {
  const ctx = { summary: S, now: NOW, goal: { value: 5000, kind: 'set' } };
  assert.deepEqual(L.PAGES, ['today', 'channels', 'last', 'goal', 'clock']);
  for (const p of L.PAGES) assert.ok(L.pageCard(p, ctx).kicker, p);
  assert.equal(L.pageCard('today', ctx).line, '5 orders · ↑ 27.7% vs yesterday');
  assert.equal(L.pageCard('channels', ctx).rows.length, 3);
  assert.equal(L.pageCard('last', ctx).line, 'Flipkart · 45 minutes ago');
  assert.equal(L.pageCard('goal', ctx).title, '69%');
  assert.equal(L.pageCard('goal', { ...ctx, goal: null }).title, 'Not set');
  assert.equal(L.pageCard('last', { summary: L.summarise([], NOW), now: NOW }).title, 'None yet');
  assert.equal(L.pageCard('clock', ctx).title, '4:00 PM');
});

// ---- presence and quiet ---------------------------------------------------------------------
t('away after 90 s without a face (camera), or 10 minutes without a touch; back on the next sign', () => {
  let st = { here: true, since: 0, lastSign: 0 };
  let r = L.presenceStep(st, { seen: false, camera: true }, 89_000);
  assert.equal(r.changed, null);
  r = L.presenceStep(r.state, { seen: false, camera: true }, 91_000);
  assert.equal(r.changed, 'left');
  assert.equal(r.state.here, false);
  r = L.presenceStep(r.state, { seen: true, camera: true }, 200_000);
  assert.equal(r.changed, 'arrived');
  assert.equal(r.awayMs, 200_000);
  st = { here: true, since: 0, lastSign: 0 };
  assert.equal(L.presenceStep(st, { active: false }, 9 * 60_000).changed, null);
  assert.equal(L.presenceStep(st, { active: false }, 10 * 60_000 + 1000).changed, 'left');
  assert.equal(L.presenceStep(st, { active: true }, 10 * 60_000 + 1000).changed, null, 'a touch keeps you here');
});

t('quiet hours (India time, across midnight) and how Flo may speak', () => {
  assert.equal(L.inQuietHours(at('2026-12-08T17:00:00Z')), true);    // 10:30 PM
  assert.equal(L.inQuietHours(at('2026-12-08T02:00:00Z')), true);    // 7:30 AM
  assert.equal(L.inQuietHours(at('2026-12-08T02:30:00Z')), false);   // 8:00 AM
  assert.equal(L.inQuietHours(NOW), false);
  assert.equal(L.inQuietHours(NOW, '09:00', '09:00'), false);
  assert.equal(L.inQuietHours(at('2026-12-08T08:30:00Z'), '13:00', '15:00'), true);
  assert.equal(L.voiceMode({ here: true }), 'speak');
  assert.equal(L.voiceMode({ here: true, quiet: true }), 'soft');
  assert.equal(L.voiceMode({ here: false }), 'silent');
  assert.equal(L.voiceMode({ here: true, muted: true }), 'silent');
});

t('welcome back: what you missed, the first hello of the day, a long break, a short one', () => {
  const m = L.welcomeBack({ awayMs: 600_000, missed: [ROWS[0], ROWS[1]], summary: S, now: NOW });
  assert.equal(m.say, 'Welcome back! While you were away, 2 orders came in, 2,198 rupees. Today so far: 3,447 rupees.');
  assert.equal(m.card.kicker, 'While you were away');
  assert.equal(L.welcomeBack({ summary: S, now: NOW, firstToday: true }).say,
    'Good afternoon! Yesterday we did 4 orders, 4 thousand rupees. Today so far: 5 orders, 3,447 rupees.');
  const quietDay = L.summarise(ROWS.filter(r => r.order_date < '2026-12-07T18:30:00Z'), NOW);
  assert.match(L.welcomeBack({ summary: quietDay, now: NOW, firstToday: true }).say, /No orders yet today\.$/);
  assert.equal(L.welcomeBack({ awayMs: 31 * 60_000, summary: S, now: NOW }).say, 'Good afternoon! Today so far: 5 orders, 3,447 rupees.');
  assert.equal(L.welcomeBack({ awayMs: 5 * 60_000, summary: S, now: NOW }).say, '');
  assert.equal(L.welcomeBack({ awayMs: 60_000, summary: S, now: NOW }), null);
});

t('events the simulator and the device share', () => {
  assert.deepEqual(L.event('order.new', { amount: 649 }, NOW), { v: L.PROTOCOL, type: 'order.new', at: '2026-12-08T10:30:00.000Z', amount: 649 });
  for (const ty of ['order.new', 'orders.burst', 'milestone', 'welcome', 'say', 'face', 'gesture', 'ring', 'mode']) assert.ok(L.EVENT_TYPES.includes(ty), ty);
});

// ---- the face's pure parts ------------------------------------------------------------------
t('faces are data; a change is eased, never a jump', () => {
  assert.equal(SIZE, 466);
  assert.deepEqual(faceFor('nope'), faceFor('neutral'));
  const f = faceFor('happy');
  f.color[0] = 0; f.eyeW = 1;
  assert.notEqual(EXPRESSIONS.happy.color[0], 0, 'faceFor gives a copy');
  const a = faceFor('neutral'), b = faceFor('excited');
  assert.equal(mixFace(a, b, 0).eyeW, a.eyeW);
  assert.equal(mixFace(a, b, 1).eyeW, b.eyeW);
  assert.equal(mixFace(a, b, 0.5).mouthW, (a.mouthW + b.mouthW) / 2);
  assert.deepEqual(approach(a, b, 0), { ...a, fx: b.fx });
  const step = approach(a, b, 0.05);
  assert.ok(step.mouthW > a.mouthW && step.mouthW < b.mouthW, 'part way, no overshoot');
  assert.ok(Math.abs(step.color[1] - a.color[1]) < Math.abs(b.color[1] - a.color[1]) / 2, 'colour slower than shape');
  assert.ok(Math.abs(approach(a, b, 5).mouthW - b.mouthW) < 1e-6);
});

t('gestures end, and stay in bounds', () => {
  for (const g of GESTURES) {
    assert.ok(gestureAt(g, 0.1), g);
    assert.equal(gestureAt(g, 10), null, `${g} ends`);
  }
  assert.equal(gestureAt('nope', 0.1), null);
  assert.equal(gestureAt('bounce', -1), null);
  for (let s = 0; s <= 0.7; s += 0.05) assert.ok(gestureAt('bounce', s).dy <= 0, 'a bounce goes up');
  for (let s = 0; s <= 0.45; s += 0.05) { const w = gestureAt('wink', s).winkR; assert.ok(w >= 0 && w <= 1); }
});

t('where a touch landed on the face', () => {
  assert.equal(zoneAt(151, 207), 'eye-left');
  assert.equal(zoneAt(315, 207), 'eye-right');
  assert.equal(zoneAt(160, 200), 'eye-left');
  assert.equal(zoneAt(233, 325), 'mouth');
  assert.equal(zoneAt(233, 80), 'forehead');
  assert.equal(zoneAt(233, 420), 'chin');
  assert.equal(zoneAt(233, 233), 'face');
  assert.equal(zoneAt(10, 10), null, 'outside the round screen');
  assert.equal(zoneAt(NaN, 1), null);
});

// ---- the files agree with each other --------------------------------------------------------
const logicSrc = readFileSync(new URL('../shared/logic.js', import.meta.url), 'utf8');
const names = (src, re) => [...src.matchAll(re)].map(m => m[1]);

t('every face and gesture the rules name exists', () => {
  const faces = [...names(logicSrc, /expr: '([\w-]+)'/g),
    ...['love', 'praise', 'thanks', 'tired', 'sad', 'angry', 'excited', 'bye', 'greeting'].map(L.faceForMood)];
  assert.ok(faces.length > 25);
  for (const f of faces) assert.ok(EXPRESSION_NAMES.includes(f), `face ${f}`);
  for (const g of names(logicSrc, /gesture: '([\w-]+)'/g)) assert.ok(GESTURES.includes(g), `gesture ${g}`);
});

// ---- Flo's fixes to the old rules (docs/FLO.md) ------------------------------------------------
t('summarise: the 5 newest sales of any day, references cut to 4 characters, and yesterday by channel', () => {
  assert.deepEqual(S.recent.map(r => r.id), [3, 6, 2, 1, 8]);
  assert.deepEqual(S.recent[0], { id: 3, order_ref: '#3', channel: 'flipkart', order_date: '2026-12-08T09:45:00Z', order_value: 649, cod: true, created_at: '2026-12-08T09:45:00Z' });
  assert.equal(S.last.id, 3);
  assert.equal(L.summarise([o(1, 'amazon', 10, '2026-12-08T09:00:00Z', 'prepaid', { order_ref: '408-1234567-9876543' })], NOW).last.order_ref, '6543');
  assert.deepEqual(S.yesterdayByChannel, { shopify: { orders: 1, value: 1000 }, amazon: { orders: 1, value: 2000 }, flipkart: { orders: 2, value: 1000 } });
  const tie = L.summarise([o(20, 'amazon', 1, '2026-12-08T09:00:00Z'), o(21, 'amazon', 2, '2026-12-08T09:00:00Z')], NOW);
  assert.equal(tie.last.id, 21, 'same minute: the higher id is newer');
  assert.equal(L.summarise([o(22, 'amazon', 1, '2026-12-08T09:00:00Z', 'prepaid', { cod: true })], NOW).last.cod, true);
});

t('only a quiet command mutes; "why is it so quiet" is about the numbers', () => {
  for (const q of ['be quiet', 'Flo, keep quiet', 'shh', 'shhh', 'quiet please', 'quiet', 'can you mute yourself', 'please stop talking', 'shut up', 'silence'])
    assert.equal(ask(q)?.action, 'mute', q);
  const r = ask('why is it so quiet today');
  assert.equal(r.kind, 'numbers');
  assert.equal(r.action, undefined);
  assert.match(r.say, /^Today: 5 orders/);
  assert.notEqual(ask('is it quiet')?.action, 'mute');
});

t('a request to change something in Cflow is refused before any number; a reminder never is', () => {
  for (const q of ['cancel order 4417', 'mark the Amazon orders shipped', 'please update the stock', 'can you refund the last order', 'change the price of the blue kurti', 'print the shipping labels'])
    assert.deepEqual(ask(q) && { refuse: ask(q).refuse, kind: ask(q).kind }, { refuse: 'write', kind: 'refusal' }, q);
  assert.equal(ask('cancel order 4417').say, "I can only read sales. That's done in Cflow. Shall I remind you?");
  assert.equal(ask('remind me to cancel order 4417 at 5'), null, 'reminders go to the AI');
  assert.equal(ask("what's the status of today's orders").kind, 'numbers');
  assert.equal(ask('cancel').action, 'stop');
});

t("customers' details are never Flo's to give", () => {
  for (const q of ["what's the customer's phone number", 'who ordered it, give me the name', 'send me their address', "buyer's email please"])
    assert.equal(ask(q)?.refuse, 'customer', q);
  assert.equal(ask("what's the customer's phone number").say, "I never see customers' names or numbers. Cflow has them.");
  assert.equal(ask('remind me to call the customer about the address'), null);
});

t('amounts, said or typed', () => {
  const cases = { '80000': 80000, '80,000': 80000, '₹80,000': 80000, '80k': 80000, '80 K': 80000, '80 thousand': 80000, '1.5 lakh': 150000,
    '2 crore': 2e7, '1,20,000': 120000, '1 lakh 20 thousand': 120000, '2 crore 50 lakh': 2.5e7, 'Rs. 75000': 75000, 'INR 5000': 5000, 'no amount': null, '': null };
  for (const [text, want] of Object.entries(cases)) assert.equal(L.parseRupees(text), want, text);
});

t("setting today's goal", () => {
  const goal = q => { const r = ask(q); return r && { action: r.action, goal: r.goal, kind: r.kind }; };
  assert.deepEqual(goal('set the goal to 80 thousand'), { action: 'goal', goal: 80000, kind: 'command' });
  assert.deepEqual(goal("set today's goal to ₹80,000"), { action: 'goal', goal: 80000, kind: 'command' });
  assert.deepEqual(goal('make the target 1.5 lakh'), { action: 'goal', goal: 150000, kind: 'command' });
  assert.deepEqual(goal('change the goal to 2 crore'), { action: 'goal', goal: 2e7, kind: 'command' });
  assert.deepEqual(goal('set a goal of 80k'), { action: 'goal', goal: 80000, kind: 'command' });
  assert.deepEqual(goal('clear the goal'), { action: 'goal', goal: 0, kind: 'command' });
  assert.equal(ask('set the goal to 80 thousand').say, "Done. Today's goal is 80 thousand rupees.");
  assert.equal(ask('set the goal to 500'), null, 'under 1,000: the AI asks');
  assert.equal(ask('set the goal to 200 crore'), null, 'over 100 crore');
  assert.equal(ask('set the goal to eighty thousand'), null, 'words: the AI reads them');
  assert.equal(ask("what's the goal").say, "There's no goal yet. Say: set today's goal to 80 thousand.");
  assert.equal(ask('how close are we to the target', { goal: L.goalFor(S, 0) }).say, "We're at 86 percent of yesterday's total, 4 thousand rupees.");
});

t('the last orders, up to five, newest first', () => {
  assert.equal(ask('last three orders').say, 'The last 3: Flipkart, 649 rupees, 45 minutes ago; Shopify, 100 rupees, 5 hours ago; Amazon, 899 rupees, 6 hours ago.');
  assert.equal(ask('show me the last 10 orders').say.split(';').length, 5);
  assert.equal(ask('latest two orders', { summary: L.summarise([ROWS[2]], NOW) }).say, 'Only 1 order so far: Flipkart, 649 rupees, 45 minutes ago.');
  assert.equal(ask('last orders', { summary: L.summarise([], NOW) }).say, 'No orders yet.');
  assert.equal(ask('last amazon order').say, 'The last Amazon order: 899 rupees, 6 hours ago.');
  assert.equal(ask('last order', { summary: L.summarise([o(30, 'amazon', 0, '2026-12-08T10:20:00Z')], NOW) }).say, 'The last one was an Amazon order, amount not in yet, 10 minutes ago.');
  assert.equal(ask('last order', { summary: L.summarise([ROWS[12]], NOW) }).say, 'No orders yet today. The last one was a Flipkart order, 300 rupees, yesterday.');
  assert.equal(L.agoWords('2026-12-05T08:00:00Z', NOW), '3 days ago');
  assert.equal(L.agoWords('2026-12-07T19:00:00Z', NOW), '16 hours ago', 'today in India');
});

t('"an Amazon order"', () => {
  assert.deepEqual(['Amazon', 'Shopify', 'Flipkart', 'hour', 'unicorn', 'order'].map(L.aOrAn), ['an', 'a', 'a', 'an', 'a', 'an']);
  const lines = new Set();
  for (let id = 0; id < 40; id++) lines.add(L.newOrderSpeech({ id, order_ref: `R${id}`, channel: 'amazon', order_value: 999 }, null));
  assert.ok(lines.has('Cha-ching! An Amazon order. 999 rupees.'), [...lines].join(' | '));
  assert.ok(![...lines].some(l => /\ba Amazon\b/i.test(l)));
});

t('lines written for the old Cflow screen are gone', () => {
  assert.equal(ask('who are you').say, "I'm Flo, your desk buddy. I tell you about every sale.");
  assert.equal(ask('what can you do').say, "Ask me about today's sales, the channels, the last orders, a goal or a reminder.");
  assert.equal(L.pageCard('goal', { summary: S, now: NOW }).line, "Say: set today's goal");
  assert.doesNotMatch(logicSrc, /desk bot screen|Ask Flo|deskbot/i);
});

t('every answer says where it goes: command, numbers, refusal, smalltalk, feeling or greeting', () => {
  const KINDS = ['command', 'numbers', 'refusal', 'smalltalk', 'feeling', 'greeting'];
  const said = ['be quiet', 'unmute', 'go to sleep', 'never mind', 'set the goal to 80k', 'clear the goal', 'cancel order 4417', "customer's phone number",
    'how are we doing', 'amazon sales', 'yesterday sales', 'last order', 'last 3 orders', 'goal', 'how many orders', 'how much did we sell',
    "what's the time", 'what is the date', 'who are you', 'what can you do', 'how are you', 'tell me a joke',
    'love you', 'good job', 'thanks', "I'm tired", 'bad day', "I'm so annoyed", 'yay', 'bye', 'hello', 'hey flo'];
  for (const q of said) { const r = ask(q); assert.ok(r && KINDS.includes(r.kind), `${q} → ${r?.kind}`); }
  assert.equal(ask('be quiet').kind, 'command');
  assert.equal(ask('tell me a joke').kind, 'smalltalk');
  assert.equal(ask('love you').kind, 'feeling');
  assert.equal(ask('hello').kind, 'greeting');
  assert.equal(ask('hey flo').kind, 'greeting');
});

t('an order at 0 rupees, and the evening recap', () => {
  assert.equal(L.ZERO_HOLD_MS, 600000);
  assert.equal(L.zeroOrderSpeech({ channel: 'amazon' }), 'A new Amazon order! The amount comes when Amazon confirms it.');
  const r = L.recapLine(S, null, NOW);
  assert.equal(r.say, "That's the day: 5 orders, 3,447 rupees. 28 percent more than yesterday at this time.");
  assert.equal(r.expr, 'proud');
  assert.equal(r.card.amountText, '₹3,447');
  assert.equal(L.recapLine(S, 5000, NOW).say, "That's the day: 5 orders, 3,447 rupees. 28 percent more than yesterday at this time. 69 percent of the goal.");
  assert.equal(L.recapLine(S, 3000, NOW).expr, 'proud');
  assert.match(L.recapLine(S, 3000, NOW).say, /We beat the goal of 3 thousand rupees!$/);
  const none = L.recapLine(L.summarise([], NOW), null, NOW);
  assert.equal(none.say, "A quiet day: no orders yet. Tomorrow's a fresh start.");
  assert.equal(none.expr, 'caring');
});
