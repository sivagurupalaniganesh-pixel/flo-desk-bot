// shared/announce.js: which new orders Flo announces, and how.
//
// The hub calls planFeed() after every read of the sales feed; the claude.ai
// page does the same after every refresh. Events are plain data, shaped for the
// ESP32 too. The rules, in order (docs/FLO.md):
//   1. The first read only learns what is already there: no events.
//   2. A fresh row is one not seen before. A row from an earlier day (India
//      time) is late.
//   3. A sale of today at 0 rupees (Amazon sends some before it confirms the
//      amount) is held for 10 minutes. If the amount arrives, it is announced
//      as usual; if not, it is announced without an amount.
//   4. Today's sales, oldest first: 1 to 3 give one order.new each; 4 or more,
//      or more than the feed could list, give one orders.burst.
//   5. Late sales give one orders.late per day, spoken only from 8 AM to 10 PM.
//   6. At most one milestone (the goal, beating yesterday, a round number).
//
// Exports: planFeed, MAX_LISTED
import {
  ZERO_HOLD_MS, newOrderSpeech, burstSpeech, zeroOrderSpeech, orderCard, milestone,
  istDay, addDays, plural, spokenRupees, inrFull, inrShort,
} from './logic.js';

export const MAX_LISTED = 10;

const valueOf = r => Number(r.value) || 0;
// The order shape logic.js speaks about.
const asOrder = r => ({ id: r.id, order_ref: r.ref4, channel: r.channel, order_value: valueOf(r), order_date: r.order_date });
// The order shape an event carries.
const brief = r => ({ id: r.id, ref4: r.ref4, channel: r.channel, value: valueOf(r), at: r.order_date, cod: !!r.cod });
// Oldest first, in the order the sales arrived.
const arrival = (a, b) => (Date.parse(a.created_at ?? a.order_date) - Date.parse(b.created_at ?? b.order_date)) || (a.id - b.id);

const dayWordsFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long' });
const dayWords = (day, today) => (day === addDays(today, -1) ? 'yesterday' : dayWordsFmt.format(new Date(`${day}T00:00:00Z`)));

const MILESTONE_KICKER = { goal: "Today's goal", 'beat-yesterday': 'Beat yesterday', value: 'Milestone', orders: 'Milestone' };

export function planFeed({ rows = [], held = [], isSeen = () => false, firstRun = false, more = false,
  prevSummary = null, summary, goal = null, now = new Date() } = {}) {
  const nowMs = new Date(now).getTime();
  if (firstRun) return { events: [], seen: [...new Set(rows.map(r => r.id))], hold: [] };

  // The newest version of every candidate: held rows, then fresh rows over them.
  const since = new Map(held.map(h => [h.row.id, h.since]));
  const latest = new Map(held.map(h => [h.row.id, h.row]));
  for (const r of rows) if (since.has(r.id) || !isSeen(r.id)) latest.set(r.id, r);

  const todayRows = [], lateByDay = new Map(), hold = [];
  for (const r of latest.values()) {
    const day = istDay(r.order_date);
    if (day < summary.day) {
      if (!lateByDay.has(day)) lateByDay.set(day, []);
      lateByDay.get(day).push(r);
    } else if (valueOf(r) <= 0 && nowMs - (since.get(r.id) ?? nowMs) < ZERO_HOLD_MS) {
      hold.push({ row: r, since: since.get(r.id) ?? nowMs });
    } else {
      todayRows.push(r);
    }
  }
  todayRows.sort(arrival);

  const events = [];
  if (todayRows.length >= 4 || (more && todayRows.length)) {
    const orders = todayRows.map(asOrder);
    const value = Math.round(orders.reduce((t, o) => t + o.order_value, 0));
    const speech = more
      ? `More than ${todayRows.length} new orders! That's ${plural(summary.orders, 'order')} today, ${spokenRupees(summary.value)}.`
      : burstSpeech(orders, summary);
    events.push({
      type: 'orders.burst', speech, expr: 'excited', gesture: 'bounce',
      card: { kicker: `${more ? `${todayRows.length}+` : todayRows.length} new orders`, amount: value, amountText: inrFull(value),
              line: `Today ${inrShort(summary.value)} · ${plural(summary.orders, 'order')}`, ms: 8000 },
      orders: todayRows.slice(-MAX_LISTED).map(brief), count: todayRows.length, value, more: !!more,
    });
  } else {
    // Each order is told with the day as it stood when that order came in.
    todayRows.forEach((r, i) => {
      const later = todayRows.slice(i + 1);
      const asThen = {
        ...summary,
        orders: Math.max(1, summary.orders - later.length),
        value: Math.max(0, summary.value - Math.round(later.reduce((t, x) => t + valueOf(x), 0))),
      };
      const o = asOrder(r);
      const zero = o.order_value <= 0;
      const card = orderCard(o, asThen);
      if (zero) card.amountText = 'Amount soon';
      events.push({
        type: 'order.new', speech: zero ? zeroOrderSpeech(o) : newOrderSpeech(o, asThen), card,
        expr: asThen.orders === 1 ? 'excited' : 'happy', gesture: 'bounce', order: brief(r),
      });
    });
  }

  for (const [day, list] of [...lateByDay.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const value = Math.round(list.reduce((t, r) => t + valueOf(r), 0));
    const when = dayWords(day, summary.day);
    const who = list.length === 1 ? 'An order' : `${list.length} orders`;
    events.push({
      type: 'orders.late', speech: `${who} from ${when} just came in${value > 0 ? `, ${spokenRupees(value)}` : ''}.`,
      expr: 'happy', gesture: 'nod', speakWindowOnly: true, day, count: list.length, value,
      card: { kicker: list.length === 1 ? 'Late order' : 'Late orders', amount: value, amountText: inrFull(value),
              line: `${plural(list.length, 'order')} · ${when}`, ms: 7000 },
    });
  }

  const m = milestone(prevSummary, summary, goal ?? 0);
  if (m) {
    events.push({
      type: 'milestone', speech: m.say, expr: m.expr, gesture: m.gesture, kind: m.kind, mark: m.mark ?? (m.kind === 'goal' ? goal : summary.yesterday.value),
      card: { kicker: MILESTONE_KICKER[m.kind] || 'Milestone', amount: summary.value, amountText: inrFull(summary.value),
              line: `${plural(summary.orders, 'order')} today`, ms: 8000 },
    });
  }

  const seen = [...todayRows, ...[...lateByDay.values()].flat()].map(r => r.id);
  return { events, seen, hold };
}
