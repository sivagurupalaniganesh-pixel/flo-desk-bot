// The sales feed (shared/feed.js): checked, cleaned to 4-character references,
// and turned into the same numbers summarise() makes from the orders.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { summarise } from '../shared/logic.js';
import { validateFeed, cleanFeed, fromFeed, fromTotals, fromRecent, withRecent, ref4, MAX_NEW } from '../shared/feed.js';

const load = f => JSON.parse(readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8'));
const { rows: ROWS, now } = load('rows.json');
const NOW = new Date(now);
const RAW = load('feed.json');
const SQL = load('sql-rows.json');
const copy = x => structuredClone(x);
const noCreated = rows => rows.map(({ created_at, ...r }) => r);

test('ref4: the last 4 characters only', () => {
  assert.equal(ref4('408-1234567-9876543'), '6543');
  assert.equal(ref4('#1042'), '1042');
  assert.equal(ref4('OD9'), 'OD9');
  assert.equal(ref4(null), '');
  assert.equal(ref4('  #1042 '), '1042');
});

test('a good feed passes; a bad one says what is wrong', () => {
  assert.deepEqual(validateFeed(RAW), { ok: true });
  const bad = (mutate, error) => { const f = copy(RAW); mutate(f); assert.deepEqual(validateFeed(f), { ok: false, error }); };
  bad(f => { f.ok = false; }, 'ok is not true');
  bad(f => { f.as_of = 'soon'; }, 'as_of is not a time');
  bad(f => { f.day = '8 Dec'; }, 'day is not a date');
  bad(f => { delete f.today.by_channel.amazon; }, 'today.by_channel.amazon is missing');
  bad(f => { f.yesterday.orders = 1.5; }, 'yesterday.orders is not a count');
  bad(f => { f.yesterday_so_far.value = '2700'; }, 'yesterday_so_far.value is not an amount');
  bad(f => { f.last5.push(copy(f.last5[0])); }, 'last5 is not a list of up to 5');
  bad(f => { f.last5[1].channel = 'b2b'; }, 'last5[1].channel is not a sale channel');
  bad(f => { f.new[2].created_at = null; }, 'new[2].created_at is not a time');
  bad(f => { f.new[0].cod = 'no'; }, 'new[0].cod is not true or false');
  bad(f => { f.new = Array(MAX_NEW + 1).fill(f.new[0]); }, `new is not a list of up to ${MAX_NEW}`);
  bad(f => { delete f.more; }, 'more is not true or false');
  assert.equal(validateFeed(null).ok, false);
  assert.equal(validateFeed({ ok: false, code: 'invalid' }).ok, false);
});

test('cleanFeed keeps only the feed fields and never a full reference', () => {
  const f = copy(RAW);
  f.extra = 'x';
  f.new[0].customer_name = 'Someone';
  f.last5[0].customer_phone = '9876543210';
  const c = cleanFeed(f);
  assert.deepEqual(Object.keys(c).sort(), ['as_of', 'day', 'last5', 'more', 'new', 'ok', 'today', 'yesterday', 'yesterday_so_far']);
  assert.deepEqual(Object.keys(c.last5[0]).sort(), ['channel', 'cod', 'id', 'order_date', 'ref4', 'value']);
  assert.deepEqual(Object.keys(c.new[0]).sort(), ['channel', 'cod', 'created_at', 'id', 'order_date', 'ref4', 'value']);
  const text = JSON.stringify(c);
  for (const r of ROWS) if (r.order_ref.length > 4) assert.ok(!text.includes(r.order_ref), r.order_ref);
  assert.doesNotMatch(text, /Someone|9876543210|"ref"/);
  assert.equal(c.last5[0].ref4, '0123');
  assert.throws(() => cleanFeed({ ok: true }), e => e.code === 'bad_response');
});

test('the feed gives exactly the numbers the orders give (parity)', () => {
  const fromRows = summarise(noCreated(ROWS), NOW);
  const fromTheFeed = fromFeed(cleanFeed(RAW), NOW);
  assert.deepEqual(fromTheFeed, fromRows);
  assert.equal(fromTheFeed.orders, 7);
  assert.equal(fromTheFeed.value, 6196);
  assert.deepEqual(fromTheFeed.yesterdaySoFar, { orders: 2, value: 2700 });
  assert.equal(fromTheFeed.deltaPct, 129.5);
  assert.equal(fromTheFeed.last.id, 108, 'the newest of today, even at 0 rupees');
  assert.deepEqual(fromTheFeed.recent.map(r => r.id), [108, 115, 106, 103, 102], 'same minute: the higher id first');
});

test('no sales of today: last is empty, recent still holds the newest', () => {
  const f = cleanFeed(RAW);
  f.last5 = f.last5.map(r => ({ ...r, order_date: '2026-12-07T09:00:00+00:00' }));
  const s = fromFeed(f, NOW);
  assert.equal(s.last, null);
  assert.equal(s.recent.length, 5);
  assert.equal(fromFeed({ ...f, yesterday_so_far: { orders: 0, value: 0 } }, NOW).deltaPct, null);
});

test('the claude.ai queries give the same numbers, for the chosen organisation only', () => {
  const fromRows = summarise(noCreated(ROWS), NOW);
  const totals = fromTotals(SQL.totals, 'org-a', NOW);
  assert.deepEqual(totals, { ...fromRows, last: null, recent: [] });
  const recent = fromRecent(SQL.recent, 'org-a');
  assert.equal(recent.length, 10);
  assert.ok(recent.every(r => r.order_ref.length <= 4));
  assert.deepEqual(withRecent(totals, recent), fromRows);
  const empty = fromTotals([], 'org-a', NOW);
  assert.equal(empty.day, '2026-12-08');
  assert.equal(empty.orders, 0);
  assert.equal(empty.deltaPct, null);
  assert.equal(fromTotals(SQL.totals, 'org-b', NOW).orders, 9);
  assert.deepEqual(fromRecent(SQL.recent, 'org-b').map(r => r.id), [900]);
});
