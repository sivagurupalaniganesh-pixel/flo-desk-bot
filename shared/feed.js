// shared/feed.js: the sales feed, checked, cleaned and turned into Flo's numbers.
//
// The hub reads one thing from Cflow: the read-only feed of
// fn_sales_feed_public (docs/cflow-read-door.sql). It has today's and
// yesterday's totals, the 5 newest sales and the sales new since the last read.
// cleanFeed() keeps only those fields and cuts every order reference to its
// last 4 characters, so a full reference never goes further than this file.
//
// The claude.ai edition reads the same numbers with two queries (TOTALS and
// RECENT, claude/sql.js); fromTotals() and fromRecent() turn their rows into
// the same Summary that summarise() in logic.js makes from order rows.
//
// Exports: validateFeed, cleanFeed, fromFeed, fromTotals, fromRecent, withRecent, ref4, MAX_NEW
import { SALE_CHANNELS, istDay, summarise } from './logic.js';

export const MAX_NEW = 300;

// The last 4 characters of a reference: "#1042" → "1042", "408-…-9876543" → "6543".
export const ref4 = ref => String(ref ?? '').trim().slice(-4);

const isObj = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const num = x => typeof x === 'number' && Number.isFinite(x) && x >= 0;
const isDay = x => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x);
const isTime = x => typeof x === 'string' && x.length <= 40 && !Number.isNaN(Date.parse(x));

function totalsProblem(t, path, withChannels) {
  if (!isObj(t)) return `${path} is missing`;
  if (!num(t.orders) || !Number.isInteger(t.orders)) return `${path}.orders is not a count`;
  if (!num(t.value)) return `${path}.value is not an amount`;
  if (withChannels) {
    if (!isObj(t.by_channel)) return `${path}.by_channel is missing`;
    for (const c of SALE_CHANNELS) {
      const p = totalsProblem(t.by_channel[c], `${path}.by_channel.${c}`, false);
      if (p) return p;
    }
  }
  return null;
}

function rowProblem(r, path, needsCreated) {
  if (!isObj(r)) return `${path} is not a row`;
  if (!Number.isSafeInteger(r.id) || r.id < 0) return `${path}.id is not an id`;
  if (r.ref != null && typeof r.ref !== 'string') return `${path}.ref is not text`;
  if (!SALE_CHANNELS.includes(r.channel)) return `${path}.channel is not a sale channel`;
  if (!isTime(r.order_date)) return `${path}.order_date is not a time`;
  if (!num(r.value)) return `${path}.value is not an amount`;
  if (typeof r.cod !== 'boolean') return `${path}.cod is not true or false`;
  if (needsCreated && !isTime(r.created_at)) return `${path}.created_at is not a time`;
  return null;
}

// A raw feed as the read door returns it: { ok: true } or { ok: false, error }.
export function validateFeed(raw) {
  const bad = error => ({ ok: false, error });
  if (!isObj(raw)) return bad('not an object');
  if (raw.ok !== true) return bad('ok is not true');
  if (!isTime(raw.as_of)) return bad('as_of is not a time');
  if (!isDay(raw.day)) return bad('day is not a date');
  for (const [k, ch] of [['today', true], ['yesterday', true], ['yesterday_so_far', false]]) {
    const p = totalsProblem(raw[k], k, ch);
    if (p) return bad(p);
  }
  if (!Array.isArray(raw.last5) || raw.last5.length > 5) return bad('last5 is not a list of up to 5');
  for (const [i, r] of raw.last5.entries()) { const p = rowProblem(r, `last5[${i}]`, false); if (p) return bad(p); }
  if (!Array.isArray(raw.new) || raw.new.length > MAX_NEW) return bad(`new is not a list of up to ${MAX_NEW}`);
  for (const [i, r] of raw.new.entries()) { const p = rowProblem(r, `new[${i}]`, true); if (p) return bad(p); }
  if (typeof raw.more !== 'boolean') return bad('more is not true or false');
  return { ok: true };
}

const cleanTotals = t => ({ orders: t.orders, value: Math.round(t.value) });
const cleanByChannel = b => Object.fromEntries(SALE_CHANNELS.map(c => [c, cleanTotals(b[c])]));
function cleanRow(r, withCreated) {
  const row = { id: r.id, ref4: ref4(r.ref), channel: r.channel, order_date: r.order_date, value: r.value, cod: r.cod };
  if (withCreated) row.created_at = r.created_at;
  return row;
}

// Only the Feed's own fields, references cut to 4 characters. Throws
// { code: 'bad_response', error } when the feed is not one.
export function cleanFeed(raw) {
  const v = validateFeed(raw);
  if (!v.ok) throw Object.assign(new Error(`bad feed: ${v.error}`), { code: 'bad_response', error: v.error });
  return {
    ok: true, as_of: raw.as_of, day: raw.day,
    today: { ...cleanTotals(raw.today), by_channel: cleanByChannel(raw.today.by_channel) },
    yesterday: { ...cleanTotals(raw.yesterday), by_channel: cleanByChannel(raw.yesterday.by_channel) },
    yesterday_so_far: cleanTotals(raw.yesterday_so_far),
    last5: raw.last5.map(r => cleanRow(r, false)),
    new: raw.new.map(r => cleanRow(r, true)),
    more: raw.more,
  };
}

const feedRowToRow = r => {
  const row = { id: r.id, order_ref: r.ref4, channel: r.channel, order_date: r.order_date, order_value: r.value, cod: r.cod };
  if (r.created_at) row.created_at = r.created_at;
  return row;
};
const delta = (value, base) => (base > 0 ? Math.round(((value - base) / base) * 1000) / 10 : null);
const byChannelOf = b => Object.fromEntries(SALE_CHANNELS.map(c => [c, { orders: b[c].orders, value: b[c].value }]));

// Newest first: by order date, then by id (as summarise() and the SQL sort).
const newestFirst = (a, b) => (Date.parse(b.order_date) - Date.parse(a.order_date)) || (b.id - a.id);

// The Summary of a cleaned feed. On the same orders it equals summarise(rows, now).
export function fromFeed(feed, now = new Date()) {
  const recent = feed.last5.map(feedRowToRow).sort(newestFirst).slice(0, 5);
  return {
    day: feed.day,
    orders: feed.today.orders, value: feed.today.value, byChannel: byChannelOf(feed.today.by_channel),
    yesterday: { orders: feed.yesterday.orders, value: feed.yesterday.value },
    yesterdayByChannel: byChannelOf(feed.yesterday.by_channel),
    yesterdaySoFar: { orders: feed.yesterday_so_far.orders, value: feed.yesterday_so_far.value },
    last: recent.find(r => istDay(r.order_date) === feed.day) ?? null,
    recent,
    deltaPct: delta(feed.today.value, feed.yesterday_so_far.value),
  };
}

const n0 = x => { const v = Number(x); return Number.isFinite(v) ? v : 0; };

// The claude.ai edition: a Summary from the TOTALS rows of one organisation
// (one row per channel that sold today or yesterday). recent and last stay
// empty; withRecent() fills them from the RECENT rows.
export function fromTotals(rowsB, orgId, now = new Date()) {
  const rows = (rowsB || []).filter(r => String(r.org_id) === String(orgId) && SALE_CHANNELS.includes(r.channel));
  const s = summarise([], now);
  if (rows[0]?.day && isDay(String(rows[0].day))) s.day = String(rows[0].day);
  for (const r of rows) {
    const add = (t, orders, value) => { t.orders += n0(orders); t.value += Math.round(n0(value)); };
    add(s, r.today_orders, r.today_value);
    add(s.byChannel[r.channel], r.today_orders, r.today_value);
    add(s.yesterday, r.y_orders, r.y_value);
    add(s.yesterdayByChannel[r.channel], r.y_orders, r.y_value);
    add(s.yesterdaySoFar, r.ysf_orders, r.ysf_value);
  }
  s.deltaPct = delta(s.value, s.yesterdaySoFar.value);
  return s;
}

// The claude.ai edition: Rows from the RECENT rows of one organisation, newest first.
export function fromRecent(rowsC, orgId) {
  return (rowsC || [])
    .filter(r => String(r.org_id) === String(orgId) && SALE_CHANNELS.includes(r.channel) && r.order_date && !Number.isNaN(Date.parse(r.order_date)))
    .map(r => ({
      id: n0(r.id), order_ref: ref4(r.order_ref), channel: r.channel, order_date: r.order_date,
      order_value: n0(r.order_value), cod: String(r.payment_method ?? '').toLowerCase() === 'cod',
    }))
    .sort(newestFirst);
}

// A Summary with its 5 newest orders and today's last one taken from Rows.
export function withRecent(summary, rows) {
  const recent = [...(rows || [])].sort(newestFirst).slice(0, 5);
  return { ...summary, recent, last: recent.find(r => istDay(r.order_date) === summary.day) ?? null };
}
