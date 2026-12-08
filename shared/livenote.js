// shared/livenote.js: the live note that goes with every owner message to Flo's AI.
//
// Everything the AI knows about sales comes from here: the time, today's and
// yesterday's numbers, the latest orders, the goal, what Flo remembers and the
// reminders. Money uses spokenRupees, counts use plural and ages use agoWords,
// so the AI can copy them as they are. Only the Feed's numbers and Flo's own
// state go in: never a customer detail, never a full order reference.
// facts is what groundSentence() checks the AI's numbers against.
//
// Exports: buildLiveNote, pickMemories, NOTE_MAX
import { plural, spokenRupees, agoWords, CHANNELS, SALE_CHANNELS, timeText } from './logic.js';
import { goalResult, dueIst } from './tools.js';

export const NOTE_MAX = 1500;

const longFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const totals = t => `${plural(t?.orders || 0, 'order')}, ${spokenRupees(t?.value || 0)}`;
const byChannel = by => SALE_CHANNELS.filter(c => by?.[c]?.orders).map(c => `${CHANNELS[c].label} ${totals(by[c])}`).join('; ');
const amountOf = o => (Number(o.order_value) > 0 ? spokenRupees(o.order_value) : 'amount not in yet');
const VOICE = { speak: 'on', soft: 'soft chime only', silent: 'off' };
const STOP = new Set(['the', 'and', 'for', 'you', 'what', 'when', 'was', 'are', 'did', 'does', 'how', 'who', 'about', 'with', 'that', 'this',
  'have', 'has', 'from', 'tell', 'remember', 'flo', 'my', 'me', 'our', 'is', 'it', 'of', 'to', 'in', 'on', 'a', 'an']);
const words = s => new Set(String(s ?? '').toLowerCase().match(/[a-z0-9]{3,}/g)?.filter(w => !STOP.has(w)) ?? []);

// The 8 memories most worth knowing for this message: word matches first, then the newest.
export function pickMemories(memories = [], text = '', n = 8) {
  const want = words(text);
  return [...memories]
    .map(m => ({ m, score: [...words(m.fact)].filter(w => want.has(w)).length }))
    .sort((a, b) => b.score - a.score || (b.m.createdAt || 0) - (a.m.createdAt || 0))
    .slice(0, n).map(x => x.m);
}

export function buildLiveNote({ summary = null, source = 'cflow', health = 'ok', asOf = null, lastGoodAt = null, goal = null,
  memories = [], reminders = [], here = true, voice = 'speak', quiet = false, now = new Date(), text = '' } = {}) {
  const t = new Date(now);
  const voiceWord = typeof voice === 'boolean' ? (voice ? 'on' : 'off') : VOICE[voice] || 'on';
  const head = [
    "LIVE NOTE (from Flo's hub, not from the owner)",
    `Time: ${longFmt.format(t).replace(/,/g, '')}, ${timeText(t)} India time. Owner: ${here ? 'at the desk' : 'away'}. Voice: ${voiceWord}. Quiet hours: ${quiet ? 'yes' : 'no'}.`,
  ];

  const usable = summary && (source === 'demo' || ['ok', 'stale'].includes(health) || lastGoodAt);
  const sales = [], yesterdayDetail = [];
  let latest = [], goalFacts = null;
  if (usable) {
    const s = summary;
    const by = byChannel(s.byChannel);
    sales.push(`Today so far: ${totals(s)}.${by ? ` ${by}.` : ''}`);
    const d = s.deltaPct;
    const cmp = d == null ? '' : Math.round(d) === 0 ? '; today is level' : `; today is ${Math.abs(Math.round(d))} percent ${d > 0 ? 'ahead' : 'behind'}`;
    sales.push(`Same time yesterday: ${s.yesterdaySoFar?.orders ? totals(s.yesterdaySoFar) : 'no orders'}${cmp}.`);
    const yby = byChannel(s.yesterdayByChannel);
    yesterdayDetail.push(`Yesterday, whole day: ${totals(s.yesterday)}.`, yby ? ` ${yby}.` : '');
    const g = goalResult(s, goal);
    if (g.goal) {
      goalFacts = { value: g.goal, done_pct: g.done_pct, left: Math.max(0, Math.round(g.goal - (Number(s.value) || 0))) };
      sales.push(`Goal: ${g.goal_spoken}; ${g.done_pct} percent done; ${goalFacts.left > 0 ? `${g.left_spoken} to go` : 'reached'}.`);
    } else sales.push('Goal: none set.');
    latest = (s.recent || []).slice(0, 3);
  }

  const latestLine = list => `Latest orders: ${list.length
    ? list.map(o => `${CHANNELS[o.channel]?.label || 'An order'}, ${amountOf(o)}, ${agoWords(o.order_date, t)}${o.order_ref ? `, ending ${o.order_ref}` : ''}`).join('. ')
    : 'none yet'}.`;

  const mem = pickMemories(memories, text);
  const memLine = list => (list.length ? `Remembered: ${list.map(m => m.fact.trim().replace(/\.?$/, '.')).join(' ')}` : '');

  const nowMs = t.getTime();
  const due = reminders.filter(r => r.dueAt <= nowMs);
  const next = reminders.filter(r => r.dueAt > nowMs).sort((a, b) => a.dueAt - b.dueAt)[0];
  const remLine = reminders.length
    ? `Reminders: ${due.length ? `due now: ${due.map(r => r.text).join('; ')}` : 'none due'}.${next ? ` Next: ${next.text} at ${dueIst(next.dueAt, t)}.` : ''}`
    : 'Reminders: none.';

  let dataLine;
  if (source === 'demo') dataLine = 'Sales data: Demo orders, not real.';
  else if (health === 'ok') dataLine = `Sales data: live from Cflow${asOf ? `, as of ${timeText(asOf)}` : ''}.`;
  else if (health === 'stale') dataLine = `Sales data: from Cflow${asOf ? ` as of ${timeText(asOf)}` : ''}; it may be a few minutes old.`;
  else dataLine = `Sales data: Sales numbers unavailable right now${lastGoodAt ? `; last good data ${timeText(lastGoodAt)}` : ''}.`;

  // Shorten until it fits: fewer memories, no yesterday by channel, fewer orders.
  const build = (memN, yDetail, latestN) => [...head, ...sales.slice(0, 2), ...(usable ? [yDetail ? yesterdayDetail.join('') : yesterdayDetail[0]] : []),
    ...sales.slice(2), ...(usable ? [latestLine(latest.slice(0, latestN))] : []), memLine(mem.slice(0, memN)), remLine, dataLine].filter(Boolean).join('\n');
  let note = build(8, true, 3);
  for (const [m, y, l] of [[5, true, 3], [3, true, 3], [3, false, 3], [1, false, 2], [0, false, 1]]) {
    if (note.length <= NOTE_MAX) break;
    note = build(m, y, l);
  }
  if (note.length > NOTE_MAX) note = `${note.slice(0, NOTE_MAX - 1)}…`;

  const facts = usable ? {
    summary: { orders: summary.orders, value: summary.value, byChannel: summary.byChannel, yesterday: summary.yesterday,
      yesterdayByChannel: summary.yesterdayByChannel, yesterdaySoFar: summary.yesterdaySoFar, deltaPct: summary.deltaPct },
    goal: goalFacts,
    latest: latest.map(o => ({ order_value: o.order_value, ref4: o.order_ref })),
  } : {};
  return { text: note, facts };
}
