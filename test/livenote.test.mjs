// The live note that goes with every owner message (shared/livenote.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildLiveNote, pickMemories, NOTE_MAX } from '../shared/livenote.js';
import { fromFeed, cleanFeed } from '../shared/feed.js';
import { factsFrom, groundSentence } from '../shared/reply.js';

const RAW = JSON.parse(readFileSync(new URL('./fixtures/feed.json', import.meta.url), 'utf8'));
const NOW = new Date('2026-12-08T10:35:00Z');   // 4:05 PM in India
const S = fromFeed(cleanFeed(RAW), NOW);
const MEM = [
  { id: 'm1', fact: "Owner's sister's wedding is on 20 December 2026", kind: 'date', date: '2026-12-20', asked: true, createdAt: 1 },
  { id: 'm2', fact: 'Owner likes masala chai at 4', kind: 'preference', date: null, asked: true, createdAt: 2 },
];
const REM = [{ id: 'r1', text: 'call the tailor', dueAt: Date.parse('2026-12-08T13:00:00Z') }];
const note = (o = {}) => buildLiveNote({ summary: S, source: 'cflow', health: 'ok', asOf: '2026-12-08T10:34:00Z', lastGoodAt: null, goal: 10000,
  memories: MEM, reminders: REM, here: true, voice: 'speak', quiet: false, now: NOW, text: 'when is the wedding', ...o });

test('the note, line by line', () => {
  assert.equal(note().text, [
    "LIVE NOTE (from Flo's hub, not from the owner)",
    'Time: Tuesday 8 December 2026, 4:05 PM India time. Owner: at the desk. Voice: on. Quiet hours: no.',
    'Today so far: 7 orders, 6,196 rupees. Shopify 4 orders, 4,648 rupees; Amazon 2 orders, 899 rupees; Flipkart 1 order, 649 rupees.',
    'Same time yesterday: 2 orders, 2,700 rupees; today is 130 percent ahead.',
    'Yesterday, whole day: 4 orders, 4 thousand rupees. Shopify 1 order, 1 thousand rupees; Amazon 1 order, 2 thousand rupees; Flipkart 2 orders, 1 thousand rupees.',
    'Goal: 10 thousand rupees; 62 percent done; 3,804 rupees to go.',
    'Latest orders: Amazon, amount not in yet, 15 minutes ago, ending 0123. Shopify, 350 rupees, 23 minutes ago, ending 1046. Shopify, 2,499 rupees, 23 minutes ago, ending 1045.',
    "Remembered: Owner's sister's wedding is on 20 December 2026. Owner likes masala chai at 4.",
    'Reminders: none due. Next: call the tailor at 6:30 PM today.',
    'Sales data: live from Cflow, as of 4:04 PM.',
  ].join('\n'));
});

test('demo, stale, unavailable, away and quiet', () => {
  assert.match(note({ source: 'demo' }).text, /\nSales data: Demo orders, not real\.$/);
  assert.match(note({ health: 'stale' }).text, /\nSales data: from Cflow as of 4:04 PM; it may be a few minutes old\.$/);
  assert.match(note({ health: 'unreachable', lastGoodAt: '2026-12-08T08:40:00Z' }).text, /\nSales data: Sales numbers unavailable right now; last good data 2:10 PM\.$/);
  const none = note({ summary: null, health: 'token_invalid' });
  assert.doesNotMatch(none.text, /Today so far|Latest orders|Goal/);
  assert.deepEqual(none.facts, {});
  assert.match(note({ here: false, voice: 'soft', quiet: true }).text, /Owner: away\. Voice: soft chime only\. Quiet hours: yes\./);
  assert.match(note({ goal: null }).text, /\nGoal: none set\.\n/);
  assert.match(note({ goal: 5000 }).text, /\nGoal: 5 thousand rupees; 124 percent done; reached\.\n/);
  assert.match(note({ reminders: [] }).text, /\nReminders: none\.\n/);
  assert.match(note({ reminders: [{ id: 'r0', text: 'pay rent', dueAt: NOW.getTime() - 60_000 }, ...REM] }).text, /Reminders: due now: pay rent\. Next: call the tailor/);
});

test('the AI can repeat every number in the note, and nothing else', () => {
  const f = factsFrom(note().facts);
  for (const ok of ['Today: 7 orders, 6,196 rupees.', '62 percent of the goal, 3,804 rupees to go.', 'The last Shopify one was 350 rupees, ending 1046.',
    "Yesterday: 4 thousand rupees.", '130 percent ahead.', 'Shopify has 4 orders, 4,648 rupees.'])
    assert.equal(groundSentence(ok, f).ok, true, ok);
  for (const bad of ['Today: 8 orders.', '6,200 rupees so far.', 'Ending 4821.', '3,800 rupees to go.']) assert.equal(groundSentence(bad, f).ok, false, bad);
});

test('memories: matches first, then the newest; the note stays under 1,500 characters', () => {
  const many = Array.from({ length: 30 }, (_, i) => ({ id: `x${i}`, fact: `Fact number ${i} about the shop and its long history of selling kurtis in Chennai`, kind: 'other', createdAt: 100 + i }));
  assert.deepEqual(pickMemories([...many, ...MEM], 'wedding').map(m => m.id).slice(0, 2), ['m1', 'x29']);
  assert.equal(pickMemories(many, '').length, 8);
  const long = note({ memories: [...many, ...MEM] });
  assert.ok(long.text.length <= NOTE_MAX, String(long.text.length));
  assert.match(long.text, /wedding/);
  assert.match(long.text, /\nSales data: live from Cflow/);
});
