// Which new orders Flo announces, and how (shared/announce.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planFeed, MAX_LISTED } from '../shared/announce.js';
import { fromFeed, cleanFeed } from '../shared/feed.js';
import { ZERO_HOLD_MS } from '../shared/logic.js';

const RAW = JSON.parse(readFileSync(new URL('./fixtures/feed.json', import.meta.url), 'utf8'));
const FEED = cleanFeed(RAW);
const NOW = new Date('2026-12-08T10:30:00Z');
const S = fromFeed(FEED, NOW);
const row = (id, value, order_date, channel = 'shopify', created_at = order_date) => ({ id, ref4: String(id).slice(-4), channel, order_date, value, cod: false, created_at });
const plan = (o = {}) => planFeed({ rows: [], held: [], isSeen: () => false, firstRun: false, more: false, prevSummary: S, summary: S, goal: null, now: NOW, ...o });

test('the first read learns what is there and says nothing', () => {
  const r = planFeed({ rows: FEED.new, firstRun: true, summary: S, now: NOW });
  assert.deepEqual(r.events, []);
  assert.deepEqual(r.seen.sort(), FEED.new.map(x => x.id).sort());
  assert.deepEqual(r.hold, []);
});

test('one to three sales: one order.new each, oldest first, with the day as it stood', () => {
  const rows = [row(201, 1299, '2026-12-08T10:25:00Z'), row(200, 499, '2026-12-08T10:20:00Z', 'amazon')];
  const r = plan({ rows });
  assert.deepEqual(r.events.map(e => [e.type, e.order.id]), [['order.new', 200], ['order.new', 201]]);
  assert.match(r.events[0].speech, /Amazon|amazon/);
  assert.match(r.events[0].speech, / 499 rupees\. That's 6 orders today, 4,897 rupees\.$/);
  assert.match(r.events[1].speech, / 1,299 rupees\. That's 7 orders today, 6,196 rupees\.$/);
  assert.deepEqual(r.events[1].order, { id: 201, ref4: '201', channel: 'shopify', value: 1299, at: '2026-12-08T10:25:00Z', cod: false });
  assert.equal(r.events[1].card.amountText, '₹1,299');
  assert.deepEqual(r.seen, [200, 201]);
  assert.deepEqual(r.hold, []);
});

test('already seen rows are skipped', () => {
  const r = plan({ rows: [row(201, 1299, '2026-12-08T10:25:00Z')], isSeen: id => id === 201 });
  assert.deepEqual(r.events, []);
  assert.deepEqual(r.seen, []);
});

test('four or more, or more than the feed could list: one burst, at most 10 listed', () => {
  const rows = Array.from({ length: 12 }, (_, i) => row(300 + i, 100, `2026-12-08T10:${String(10 + i).padStart(2, '0')}:00Z`));
  const r = plan({ rows });
  assert.equal(r.events.length, 1);
  const b = r.events[0];
  assert.equal(b.type, 'orders.burst');
  assert.equal(b.count, 12);
  assert.equal(b.value, 1200);
  assert.equal(b.orders.length, MAX_LISTED);
  assert.equal(b.orders.at(-1).id, 311, 'the newest are listed');
  assert.equal(b.more, false);
  assert.equal(b.speech, "12 new orders! 1,200 rupees together. That's 7 orders today, 6,196 rupees.");
  assert.equal(r.seen.length, 12);
  const m = plan({ rows: rows.slice(0, 2), more: true }).events[0];
  assert.equal(m.type, 'orders.burst');
  assert.equal(m.more, true);
  assert.equal(m.speech, "More than 2 new orders! That's 7 orders today, 6,196 rupees.");
});

test('a sale at 0 rupees is held for 10 minutes, then told with or without its amount', () => {
  const zero = row(400, 0, '2026-12-08T10:29:00Z', 'amazon');
  const first = plan({ rows: [zero] });
  assert.deepEqual(first.events, []);
  assert.deepEqual(first.seen, []);
  assert.deepEqual(first.hold, [{ row: zero, since: NOW.getTime() }]);

  const later = new Date(NOW.getTime() + 5 * 60_000);
  const still = plan({ rows: [zero], held: first.hold, now: later });
  assert.deepEqual(still.hold, first.hold, 'the first time it was seen counts');
  assert.deepEqual(still.events, []);

  const priced = plan({ rows: [{ ...zero, value: 899 }], held: first.hold, now: later });
  assert.equal(priced.events[0].type, 'order.new');
  assert.match(priced.events[0].speech, /899 rupees/);
  assert.deepEqual(priced.hold, []);
  assert.deepEqual(priced.seen, [400]);

  const done = plan({ rows: [], held: first.hold, now: new Date(NOW.getTime() + ZERO_HOLD_MS) });
  assert.equal(done.events[0].speech, 'A new Amazon order! The amount comes when Amazon confirms it.');
  assert.equal(done.events[0].card.amountText, 'Amount soon');
  assert.deepEqual(done.seen, [400]);
  assert.deepEqual(done.hold, []);
});

test('late sales: one event per day, spoken only in the day window', () => {
  const rows = [row(500, 700, '2026-12-07T15:00:00Z'), row(501, 300, '2026-12-07T16:00:00Z'), row(502, 999, '2026-12-05T08:00:00Z'), row(503, 0, '2026-12-07T12:00:00Z', 'amazon')];
  const r = plan({ rows });
  assert.deepEqual(r.events.map(e => [e.type, e.day, e.count, e.value]), [['orders.late', '2026-12-05', 1, 999], ['orders.late', '2026-12-07', 3, 1000]]);
  assert.equal(r.events[0].speech, 'An order from 5 December just came in, 999 rupees.');
  assert.equal(r.events[1].speech, '3 orders from yesterday just came in, 1 thousand rupees.');
  assert.ok(r.events.every(e => e.speakWindowOnly === true));
  assert.deepEqual(r.seen.sort(), [500, 501, 502, 503]);
  assert.deepEqual(r.hold, [], 'late rows are never held');
});

test('a milestone comes after the orders, at most one', () => {
  const prev = { ...S, value: 5900, orders: 6 };
  const r = plan({ rows: [row(600, 296, '2026-12-08T10:29:00Z')], prevSummary: prev, goal: 6000 });
  assert.deepEqual(r.events.map(e => e.type), ['order.new', 'milestone']);
  const m = r.events[1];
  assert.equal(m.kind, 'goal');
  assert.equal(m.mark, 6000);
  assert.equal(m.speech, "We hit today's goal of 6 thousand rupees!");
  assert.equal(m.card.kicker, "Today's goal");
  assert.equal(plan({ prevSummary: S }).events.length, 0);
});
