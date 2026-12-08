// shared/logic.js: Flo's rules, without a screen (docs/FLO.md).
//
// What counts as a sale and how today compares with yesterday; what Flo says
// when an order lands, when a mark is crossed and when you come back; which
// questions it answers by itself (free, instant) and which go to Flo's AI; what
// a touch was (tap, double tap, hold, swipe, pet, tickle) and how the face
// answers it; whether you are at the desk; and when it must stay quiet. Pure
// functions and data only: no imports, no DOM, so the tests run all of it in
// Node, the hub runs it on the server and the bot's firmware follows the same
// rules.
//
// A sale is the sales report's rule: a Shopify, Amazon or Flipkart order, by
// its order date in India, Shopify drafts (manual or unknown payment:
// exchanges, replacements) left out.
//
// Exports (main ones):
//   SALE_CHANNELS, CHANNELS, isDraft, countsAsSale, summarise(rows, now)
//   istDay, istMinutes, addDays, dayStartIso
//   inrShort, inrFull, spokenRupees, plural, parseRupees, aOrAn
//   newOrderSpeech, burstSpeech, zeroOrderSpeech, orderCard, milestone, goalFor, recapLine
//   readMood, cleanHeard, localReply(text, ctx), QUIET_CMD, WRITE, CUSTOMER, IS_REMINDER
//   classifyTouch(points), touchReaction(kind, zone), isTickle(taps, now)
//   PAGES, pageCard(page, ctx)
//   PRESENCE, presenceStep(state, signs, now), inQuietHours, voiceMode, welcomeBack
//   PROTOCOL, EVENT_TYPES, event(type, data, now)

// ---- the events the bot runs on --------------------------------------------------
// Version 1 events; the hub speaks protocol v2 (shared/protocol.js), which accepts these names.
export const PROTOCOL = 1;
export const EVENT_TYPES = ['order.new', 'orders.burst', 'sales.today', 'milestone', 'welcome', 'say', 'face', 'gesture', 'ring', 'mode'];
export function event(type, data = {}, now = new Date()) {
  return { v: PROTOCOL, type, at: new Date(now).toISOString(), ...data };
}

// ---- channels and sales ----------------------------------------------------------
export const SALE_CHANNELS = ['shopify', 'amazon', 'flipkart'];
export const CHANNELS = {
  shopify:  { label: 'Shopify',  colour: [149, 191, 71] },
  amazon:   { label: 'Amazon',   colour: [255, 164, 28] },
  flipkart: { label: 'Flipkart', colour: [72, 140, 255] },
};

const TZ = 'Asia/Kolkata';
const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ });
const hmFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export function istDay(d = new Date()) { return dayFmt.format(new Date(d)); }
export function istMinutes(d = new Date()) {
  const parts = Object.fromEntries(hmFmt.formatToParts(new Date(d)).map(p => [p.type, p.value]));
  return (Number(parts.hour) % 24) * 60 + Number(parts.minute);
}
export function addDays(day, n) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
// The moment a day in India starts, as an ISO time (for a query's lower bound).
export function dayStartIso(day) { return new Date(`${day}T00:00:00+05:30`).toISOString(); }

// Exactly the report's test: coalesce(payment_method, 'unknown') in ('manual', 'unknown').
export function isDraft(o) {
  return o?.channel === 'shopify' && ['manual', 'unknown'].includes(o.payment_method ?? 'unknown');
}
export function countsAsSale(o) { return !!o && SALE_CHANNELS.includes(o.channel) && !isDraft(o); }

const blank = () => ({ orders: 0, value: 0 });
const byChannelBlank = () => Object.fromEntries(SALE_CHANNELS.map(c => [c, blank()]));

// An order as Flo keeps it: the reference cut to its last 4 characters, never more.
function toRow(o) {
  const row = {
    id: o.id ?? null, order_ref: String(o.order_ref ?? '').slice(-4), channel: o.channel, order_date: o.order_date,
    order_value: Number(o.order_value) || 0,
    cod: typeof o.cod === 'boolean' ? o.cod : String(o.payment_method ?? '').toLowerCase() === 'cod',
  };
  if (o.created_at) row.created_at = o.created_at;
  return row;
}
// Newest first: by order date, then by id.
const newer = (a, b) => {
  const d = new Date(b.order_date) - new Date(a.order_date);
  return d || (Number(b.id) || 0) - (Number(a.id) || 0);
};

// Today and yesterday from order rows (each needs channel, payment_method,
// order_date, order_value). yesterdaySoFar stops at this minute of yesterday,
// so the comparison is fair at any time of day. recent: the 5 newest sales.
export function summarise(rows, now = new Date()) {
  const today = istDay(now), yday = addDays(today, -1), nowMin = istMinutes(now);
  const out = {
    day: today, orders: 0, value: 0, byChannel: byChannelBlank(),
    yesterday: blank(), yesterdayByChannel: byChannelBlank(), yesterdaySoFar: blank(),
    last: null, recent: [], deltaPct: null,
  };
  const seen = new Set(), sales = [];
  for (const o of rows || []) {
    if (!countsAsSale(o) || !o.order_date) continue;
    const key = o.id ?? `${o.shop_id}|${o.order_ref}`;
    if (seen.has(key)) continue;
    seen.add(key);
    sales.push(o);
    const at = new Date(o.order_date);
    const d = istDay(at);
    const v = Number(o.order_value) || 0;
    if (d === today) {
      out.orders++; out.value += v;
      out.byChannel[o.channel].orders++; out.byChannel[o.channel].value += v;
      if (!out.last || newer(o, out.last) < 0) out.last = o;
    } else if (d === yday) {
      out.yesterday.orders++; out.yesterday.value += v;
      out.yesterdayByChannel[o.channel].orders++; out.yesterdayByChannel[o.channel].value += v;
      if (istMinutes(at) <= nowMin) { out.yesterdaySoFar.orders++; out.yesterdaySoFar.value += v; }
    }
  }
  const r = x => Math.round(x);
  out.value = r(out.value);
  out.yesterday.value = r(out.yesterday.value);
  out.yesterdaySoFar.value = r(out.yesterdaySoFar.value);
  for (const c of SALE_CHANNELS) {
    out.byChannel[c].value = r(out.byChannel[c].value);
    out.yesterdayByChannel[c].value = r(out.yesterdayByChannel[c].value);
  }
  if (out.last) out.last = toRow(out.last);
  out.recent = sales.sort(newer).slice(0, 5).map(toRow);
  const base = out.yesterdaySoFar.value;
  out.deltaPct = base > 0 ? Math.round(((out.value - base) / base) * 1000) / 10 : null;
  return out;
}

// ---- words and money ---------------------------------------------------------------
export const plural = (n, one, many = `${one}s`) => `${Number(n).toLocaleString('en-IN')} ${Number(n) === 1 ? one : many}`;

// The dashboard's headline money: ₹935 · ₹94.9k · ₹12.4L · ₹1.24Cr.
export function inrShort(v) {
  const x = Number(v) || 0;
  if (Math.abs(x) >= 1e7) return `₹${(x / 1e7).toFixed(2)}Cr`;
  if (Math.abs(x) >= 1e5) return `₹${(x / 1e5).toFixed(1)}L`;
  if (Math.abs(x) >= 1e3) return `₹${(x / 1e3).toFixed(1)}k`;
  return `₹${Math.round(x)}`;
}
export const inrFull = v => '₹' + Math.round(Number(v) || 0).toLocaleString('en-IN');

// Money as a voice reads it well: "1,299 rupees", "18 thousand rupees",
// "1 lakh 45 thousand rupees", "2.4 crore rupees".
export function spokenRupees(v) {
  const n = Math.round(Math.abs(Number(v) || 0));
  if (n >= 1e7) return `${Math.round(n / 1e6) / 10} crore rupees`;
  if (n >= 1e5) {
    let l = Math.floor(n / 1e5), th = Math.round((n % 1e5) / 1000);
    if (th === 100) { l += 1; th = 0; }
    return th ? `${l} lakh ${th} thousand rupees` : `${l} lakh rupees`;
  }
  if (n >= 1000 && n % 1000 === 0) return `${n / 1000} thousand rupees`;
  if (n === 1) return '1 rupee';
  return `${n.toLocaleString('en-US')} rupees`;
}

// An amount said or typed: 80000, 80,000, 1,20,000, ₹80,000, 80k, 80 thousand,
// 1.5 lakh, 2 crore, 1 lakh 20 thousand. Returns whole rupees, or null when
// there is no amount.
const UNITS = { k: 1e3, thousand: 1e3, l: 1e5, lac: 1e5, lacs: 1e5, lakh: 1e5, lakhs: 1e5, cr: 1e7, crore: 1e7, crores: 1e7 };
export function parseRupees(text) {
  const t = String(text ?? '').toLowerCase().replace(/(\d),(?=\d)/g, '$1');
  const re = /(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*(k|thousand|lakhs?|lacs?|l|crores?|cr)?(?![a-z])/g;
  let total = null, lastUnit = Infinity, end = 0, m;
  while ((m = re.exec(t))) {
    const unit = m[2] ? UNITS[m[2]] : 1;
    // A second part counts only right after the first and in a smaller unit.
    if (total != null && (!/^(?:\s|,|and)*$/.test(t.slice(end, m.index)) || unit >= lastUnit)) break;
    total = (total ?? 0) + Number(m[1]) * unit;
    lastUnit = unit; end = m.index + m[0].length;
    if (unit === 1) break;
  }
  return total != null && Number.isFinite(total) ? Math.round(total) : null;
}

// "an Amazon order", "a Shopify order".
export function aOrAn(word) {
  const w = String(word ?? '').trim().toLowerCase();
  if (/^(hour|honest|heir)/.test(w)) return 'an';
  if (/^(uni|use|usu|one|once|eu)/.test(w)) return 'a';
  return /^[aeiou]/.test(w) ? 'an' : 'a';
}
const cap = w => w.charAt(0).toUpperCase() + w.slice(1);

function hash(s) { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) | 0; return h; }
// The same seed always picks the same line (an order is announced one way).
export function pick(list, seed = Math.random()) { return list[Math.abs(hash(seed)) % list.length]; }

const timeFmt = new Intl.DateTimeFormat('en-IN', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hour12: true });
const dateFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' });
const longDateFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' });
export const timeText = (now = new Date()) => timeFmt.format(new Date(now)).replace(/\s?([ap])\.?m\.?$/i, (_, a) => ` ${a.toUpperCase()}M`);
export const dateText = (now = new Date()) => dateFmt.format(new Date(now)).replace(',', '');

export function agoWords(at, now = new Date()) {
  const min = Math.max(0, Math.round((new Date(now) - new Date(at)) / 60000));
  if (min < 1) return 'just now';
  if (min < 60) return `${plural(min, 'minute')} ago`;
  const today = istDay(now), day = istDay(at);
  if (min >= 12 * 60 && day !== today) {
    if (day === addDays(today, -1)) return 'yesterday';
    const days = Math.round((new Date(`${today}T00:00:00Z`) - new Date(`${day}T00:00:00Z`)) / 864e5);
    return `${plural(days, 'day')} ago`;
  }
  return `${plural(Math.round(min / 60), 'hour')} ago`;
}

export function greeting(now = new Date()) {
  const m = istMinutes(now);
  return m < 12 * 60 ? 'Good morning' : m < 17 * 60 ? 'Good afternoon' : 'Good evening';
}

// ---- what Flo says about orders -----------------------------------------------------
const chLabel = c => CHANNELS[c]?.label || 'new';
// An order's amount, said; Amazon sends some orders at 0 until it confirms them.
const amountSaid = o => (Number(o.order_value) > 0 ? spokenRupees(o.order_value) : 'amount not in yet');

export function newOrderSpeech(order, summary) {
  const ch = chLabel(order.channel);
  const first = summary && summary.orders === 1;
  const open = first ? `First order of the day, from ${ch}!` : pick([
    `New ${ch} order!`, `Cha-ching! ${cap(aOrAn(ch))} ${ch} order.`, `Another one from ${ch}!`, `Order in from ${ch}!`,
  ], order.order_ref ?? order.id);
  const tail = summary && summary.orders > 1 ? ` That's ${plural(summary.orders, 'order')} today, ${spokenRupees(summary.value)}.` : '';
  return `${open} ${spokenRupees(order.order_value)}.${tail}`;
}

export function burstSpeech(orders, summary) {
  const sum = orders.reduce((s, o) => s + (Number(o.order_value) || 0), 0);
  const tail = summary ? ` That's ${plural(summary.orders, 'order')} today, ${spokenRupees(summary.value)}.` : '';
  return `${orders.length} new orders! ${spokenRupees(sum)} together.${tail}`;
}

// Amazon sends some orders at 0 rupees until it confirms them. Flo holds such
// an order for 10 minutes; if the amount is still 0 it says this.
export const ZERO_HOLD_MS = 600000;
export function zeroOrderSpeech(order) {
  const ch = chLabel(order?.channel);
  return `A new ${ch} order! The amount comes when ${ch} confirms it.`;
}

export function orderCard(order, summary, shopName = '') {
  const ch = CHANNELS[order.channel];
  return {
    kicker: ch ? `${ch.label} order` : 'New order', kickerColor: ch?.colour,
    amount: Number(order.order_value) || 0, amountText: inrFull(order.order_value),
    line: summary ? `Today ${inrShort(summary.value)} · ${plural(summary.orders, 'order')}` : '',
    line2: shopName, ms: 7000,
  };
}

export const VALUE_MARKS = [5e3, 1e4, 25e3, 5e4, 75e3, 1e5, 1.5e5, 2e5, 3e5, 5e5, 7.5e5, 1e6, 2e6, 5e6, 1e7];
export const ORDER_MARKS = [10, 25, 50, 75, 100, 150, 200, 300, 500, 750, 1000];

// The goal the ring fills toward: the one the owner set, else yesterday's
// whole day (beat yesterday), else none.
export function goalFor(summary, setGoal = 0) {
  if (Number(setGoal) > 0) return { value: Number(setGoal), kind: 'set' };
  if (summary?.yesterday?.value > 0) return { value: summary.yesterday.value, kind: 'yesterday' };
  return null;
}

// The one mark crossed between two summaries of the same day, biggest news first.
export function milestone(prev, next, setGoal = 0) {
  if (!prev || !next || prev.day !== next.day) return null;
  const won = (kind, say, extra = {}) => ({ kind, say, expr: 'proud', gesture: 'bounce', ...extra });
  if (Number(setGoal) > 0 && prev.value < setGoal && next.value >= setGoal) return won('goal', `We hit today's goal of ${spokenRupees(setGoal)}!`);
  const y = next.yesterday.value;
  if (y > 0 && prev.value <= y && next.value > y) return won('beat-yesterday', `We just beat yesterday's sales of ${spokenRupees(y)}!`);
  const vm = VALUE_MARKS.filter(m => prev.value < m && next.value >= m).pop();
  if (vm) return won('value', `We just crossed ${spokenRupees(vm)} today!`, { mark: vm });
  const om = ORDER_MARKS.filter(m => prev.orders < m && next.orders >= m).pop();
  if (om) return won('orders', `That's ${om} orders today!`, { mark: om });
  return null;
}

// The evening recap: the day in one breath.
export function recapLine(summary, goal = null, now = new Date()) {
  const s = summary || summarise([], now);
  const g = Number(goal) > 0 ? Number(goal) : 0;
  const d = s.deltaPct;
  const vs = d == null ? '' : ` · ${d >= 0 ? '↑' : '↓'} ${Math.abs(d).toFixed(1).replace(/\.0$/, '')}% vs yesterday`;
  const card = { kicker: 'Today', amount: s.value, amountText: inrFull(s.value), line: `${plural(s.orders, 'order')}${vs}`, ms: 9000 };
  if (!s.orders) return { say: "A quiet day: no orders yet. Tomorrow's a fresh start.", expr: 'caring', card };
  let say = `That's the day: ${plural(s.orders, 'order')}, ${spokenRupees(s.value)}.`;
  if (d != null && Math.round(d) !== 0) say += ` ${Math.abs(Math.round(d))} percent ${d > 0 ? 'more' : 'less'} than yesterday at this time.`;
  let expr = d != null && d < 0 ? 'focused' : 'happy';
  if (g) {
    if (s.value >= g) { say += ` We beat the goal of ${spokenRupees(g)}!`; expr = 'proud'; }
    else say += ` ${Math.round((s.value / g) * 100)} percent of the goal.`;
  } else if (d != null && d >= 10) expr = 'proud';
  return { say, expr, card };
}

// ---- understanding what was said --------------------------------------------------
// Speech-to-text hears "Flo" as flow, floor, flo. Drop it, and the noise words.
export function cleanHeard(text) {
  return String(text || '').toLowerCase()
    .replace(/[“”"’‘]/g, "'")
    .replace(/[^a-z0-9₹%'\s]/g, ' ')
    .replace(/\s+/g, ' ').trim()
    .replace(/^(?:(?:hey|hi|hello|ok|okay)\s+)?(?:flo|flow|floe|floor)\b\s*/, '')
    .trim();
}

// What the owner asked for, on cleanHeard() text.
const LEAD = String.raw`^(?:(?:please|pls|can you|could you|will you|would you|go|just|now)\s+)*`;
export const IS_REMINDER = /^(?:(?:please|can you|could you)\s+)*(remind|remember)\b/;
export const WRITE = new RegExp(LEAD + String.raw`(cancel|refund|ship|dispatch|mark|update|edit|change|delete|remove|create|approve|pay|book|print|restock|reprice|assign|move)\b.*\b(orders?|stock|prices?|products?|shipments?|labels?|invoices?|refunds?|returns?|payments?|status|skus?|listings?)\b`);
export const CUSTOMER = /\b(who (placed|ordered|bought)|customer'?s?|buyer'?s?|their|his|her)\b.*\b(name|number|phone|mobile|address|email|contact|pincode)\b/;
export const QUIET_CMD = new RegExp(LEAD + String.raw`((be|keep|stay) quiet|quiet( please)?$|shh+|mute( yourself)?|shut up|stop talking|silence)\b`);

const COUNT_WORDS = { one: 1, two: 2, couple: 2, three: 3, few: 3, four: 4, five: 5 };

const MOODS = [
  ['love',     /\b(love you|you're cute|you are cute|so cute|adorable)\b/],
  ['praise',   /\b(good (job|work|boy|girl|bot)|well done|great job|nice work|you('re| are) (great|awesome|smart|amazing|the best))\b/],
  ['thanks',   /\b(thank you|thanks|thank u|thx)\b/],
  ['tired',    /\b(tired|exhausted|sleepy|long day|worn out)\b/],
  ['sad',      /\b(sad|bad day|upset|stressed|stress|depressed|not (good|well|great|okay|ok))\b/],
  ['angry',    /\b(angry|annoyed|frustrated|irritated|furious|hate)\b/],
  ['excited',  /\b(yay|woo+|we did it|great news|awesome|fantastic)\b/],
  ['bye',      /\b(bye|good ?night|see you|going home|i'm leaving|im leaving|leaving now)\b/],
  ['greeting', /^(hi|hello|hey|good (morning|afternoon|evening)|namaste|vanakkam|yo)\b/],
];

// How the person sounds, from their words: a name from MOODS, or null.
export function readMood(text) {
  const q = cleanHeard(text);
  if (!q) return null;
  for (const [mood, re] of MOODS) if (re.test(q)) return mood;
  return null;
}

const MOOD_FACE = { love: 'love', praise: 'proud', thanks: 'happy', tired: 'caring', sad: 'caring', angry: 'worried', excited: 'excited', bye: 'happy', greeting: 'happy' };
export const faceForMood = mood => MOOD_FACE[mood] || null;

const JOKES = [
  'What did the sock say to the shoe? You are my sole mate.',
  'I tried to fold a fitted sheet once. Now I just count orders.',
  'Why did the T-shirt stay calm? It knew how to keep its cool, cotton and all.',
];

// The questions Flo answers by itself, from today's numbers, at no cost.
// ctx: { summary, now, goal } (goal as goalFor() gives it). Returns null (send
// it to Flo's AI) or { say, expr, gesture?, card?, action?, goal?, refuse?, kind }.
// kind routes the answer: command, numbers and refusal are always answered
// here; smalltalk, feeling and greeting go to the AI when it is there, with this
// line as the fallback. The face follows the person's mood when they show one
// ("I'm tired, how much did we sell?" gets the caring face).
export function localReply(text, { summary = null, now = new Date(), goal = null } = {}) {
  const q = cleanHeard(text);
  const mood = readMood(text);
  const moodFace = faceForMood(mood);
  const s = summary || summarise([], now);
  const as = kind => r => ({ ...r, expr: moodFace && !['proud', 'excited'].includes(r.expr) ? moodFace : r.expr, kind });
  const numbers = as('numbers'), small = as('smalltalk');
  const command = r => ({ ...r, kind: 'command' });

  // Only the name ("hey Flo"): answer it, don't send an empty question on.
  if (!q) return String(text || '').trim() ? { say: `${greeting(now)}! What can I do for you?`, expr: 'happy', gesture: 'bounce', kind: 'greeting' } : null;

  // Commands.
  if (QUIET_CMD.test(q))
    return command({ action: 'mute', say: "Okay, I'll stay quiet. Swipe up on my face when you want me back.", expr: 'neutral', gesture: 'nod' });
  if (/\b(unmute|talk to me|you can talk|speak up|wake up)\b/.test(q))
    return command({ action: 'unmute', say: "I'm back!", expr: 'happy', gesture: 'bounce' });
  if (/\b(go to sleep|sleep now|good ?night)\b/.test(q))
    return command({ action: 'sleep', say: "Good night! I'll keep counting quietly.", expr: 'sleepy' });
  if (/^(stop|cancel|never ?mind|nothing)$/.test(q)) return command({ action: 'stop', say: '', expr: 'neutral' });

  // Flo only reads sales and never sees customers: say so before any number.
  // A reminder ("remind me to cancel order 4417") is never refused.
  if (!IS_REMINDER.test(q)) {
    if (WRITE.test(q))
      return { refuse: 'write', say: "I can only read sales. That's done in Cflow. Shall I remind you?", expr: 'caring', gesture: 'shake', kind: 'refusal' };
    if (CUSTOMER.test(q))
      return { refuse: 'customer', say: "I never see customers' names or numbers. Cflow has them.", expr: 'neutral', gesture: 'shake', kind: 'refusal' };
  }

  // Setting today's goal.
  if (/\b(clear|remove|reset|delete|drop)\s+(?:the\s+|my\s+|our\s+)?(?:today'?s\s+|daily\s+)?(goal|target)\b/.test(q))
    return command({ action: 'goal', goal: 0, say: 'Okay, no goal for today.', expr: 'neutral', gesture: 'nod' });
  if (/\b(set|make|change|put|update)\s+(?:the\s+|my\s+|our\s+|a\s+)?(?:today'?s\s+|daily\s+|new\s+)?(goal|target)\b/.test(q)) {
    const raw = String(text).toLowerCase();
    const after = raw.slice(Math.max(raw.search(/goal|target/), 0));
    const v = parseRupees(after);
    if (v == null || v < 1000 || v > 1e9) return null;
    return command({ action: 'goal', goal: v, say: `Done. Today's goal is ${spokenRupees(v)}.`, expr: 'happy', gesture: 'nod',
      card: pageCard('goal', { summary: s, now, goal: { value: v, kind: 'set' } }) });
  }

  // Business, from today's numbers. The last orders first: "last Amazon
  // order" is about one order, not Amazon's day.
  const lastN = q.match(/\b(?:last|latest|recent|newest)\s+(\d+|one|two|couple|three|few|four|five)?\s*(?:of\s+(?:the\s+)?)?orders\b/);
  if (lastN) {
    const want = Math.min(5, Math.max(1, Number(lastN[1]) || COUNT_WORDS[lastN[1]] || 3));
    const list = (s.recent || []).slice(0, want);
    if (!list.length) return numbers({ say: 'No orders yet.', expr: 'neutral' });
    const items = list.map(o => `${chLabel(o.channel)}, ${amountSaid(o)}, ${agoWords(o.order_date, now)}`);
    const head = list.length < want ? `Only ${plural(list.length, 'order')} so far: ` : `The last ${list.length === 1 ? 'one' : list.length}: `;
    return numbers({ say: `${head}${items.join('; ')}.`, expr: 'happy', card: pageCard('last', { summary: s, now }) });
  }
  const lastOne = q.match(/\b(?:last|latest|recent|newest)\s+(?:(shopify|website|amazon|flipkart)\s+)?order\b/);
  if (lastOne && !lastOne[1]) {
    const o = s.last || s.recent?.[0];
    if (!o) return numbers({ say: 'No orders yet today.', expr: 'neutral' });
    const ch = chLabel(o.channel);
    const one = `${aOrAn(ch)} ${ch} order, ${amountSaid(o)}, ${agoWords(o.order_date, now)}`;
    return numbers({ say: s.last ? `The last one was ${one}.` : `No orders yet today. The last one was ${one}.`, expr: s.last ? 'happy' : 'neutral',
      card: pageCard('last', { summary: s, now }) });
  }
  if (lastOne) {
    const key = lastOne[1] === 'website' ? 'shopify' : lastOne[1];
    const o = (s.recent || []).find(r => r.channel === key);
    if (o) return numbers({ say: `The last ${CHANNELS[key].label} order: ${amountSaid(o)}, ${agoWords(o.order_date, now)}.`, expr: 'happy' });
  }
  const chMatch = q.match(/\b(shopify|website|amazon|flipkart)\b/);
  const asksNumbers = /\b(sales|sold|sell|revenue|how much|turnover|money|made|earn|orders?|business|doing|going)\b/.test(q);
  if (chMatch && asksNumbers) {
    const key = chMatch[1] === 'website' ? 'shopify' : chMatch[1];
    const c = s.byChannel[key];
    const label = CHANNELS[key].label;
    return numbers({ say: `${label} today: ${plural(c.orders, 'order')}, ${spokenRupees(c.value)}.`, expr: c.orders ? 'happy' : 'neutral',
      card: { kicker: label, kickerColor: CHANNELS[key].colour, amount: c.value, amountText: inrFull(c.value), line: `${plural(c.orders, 'order')} today`, ms: 7000 } });
  }
  if (/\byesterday\b/.test(q) && asksNumbers) {
    const y = s.yesterday;
    return numbers({ say: `Yesterday: ${plural(y.orders, 'order')}, ${spokenRupees(y.value)}.`, expr: 'neutral',
      card: { kicker: 'Yesterday', amount: y.value, amountText: inrFull(y.value), line: plural(y.orders, 'order'), ms: 7000 } });
  }
  if (/\b(goal|target)\b/.test(q)) {
    if (!goal) return numbers({ say: "There's no goal yet. Say: set today's goal to 80 thousand.", expr: 'neutral' });
    const pct = Math.round((s.value / goal.value) * 100);
    const what = goal.kind === 'yesterday' ? "yesterday's total" : "today's goal";
    return numbers({ say: pct >= 100 ? `We passed ${what}: ${spokenRupees(s.value)} of ${spokenRupees(goal.value)}!` : `We're at ${pct} percent of ${what}, ${spokenRupees(goal.value)}.`,
      expr: pct >= 100 ? 'proud' : 'focused', card: pageCard('goal', { summary: s, now, goal }) });
  }
  if (/\b(how are we doing|how is business|how's business|hows business|how are sales|how's it going|how is it going|how did we do|how are things)\b/.test(q)
      || /\b(quiet|slow|dull|dead)\b.*\b(today|day|morning|afternoon|evening)\b/.test(q)) {
    const d = s.deltaPct;
    const cmp = d == null ? '' : d >= 0 ? ` That's ${Math.abs(Math.round(d))} percent more than this time yesterday.` : ` That's ${Math.abs(Math.round(d))} percent less than this time yesterday.`;
    return numbers({ say: `Today: ${plural(s.orders, 'order')}, ${spokenRupees(s.value)}.${cmp}`, expr: d == null || d >= 0 ? 'happy' : 'focused',
      card: pageCard('today', { summary: s, now }) });
  }
  if (/\b(how many orders|orders today|order count|number of orders|any orders|orders)\b/.test(q)) {
    const parts = SALE_CHANNELS.filter(c => s.byChannel[c].orders).map(c => `${s.byChannel[c].orders} ${CHANNELS[c].label}`);
    return numbers({ say: s.orders ? `${plural(s.orders, 'order')} today${parts.length > 1 ? `: ${parts.join(', ')}` : ''}.` : 'No orders yet today.',
      expr: s.orders ? 'happy' : 'neutral', card: pageCard('channels', { summary: s, now }) });
  }
  if (/\b(sales|sold|revenue|how much|turnover|made today|earn)\b/.test(q)) {
    return numbers({ say: `Today: ${spokenRupees(s.value)} from ${plural(s.orders, 'order')}.`, expr: s.orders ? 'happy' : 'neutral',
      card: pageCard('today', { summary: s, now }) });
  }

  // Small talk.
  if (/\bwhat('s| is)? ?the time\b|\bwhat time\b/.test(q)) return small({ say: `It's ${timeText(now)}.`, expr: 'neutral', card: pageCard('clock', { summary: s, now }) });
  if (/\b(what day|what's the date|what is the date|today's date|todays date)\b/.test(q)) return small({ say: `It's ${longDateFmt.format(new Date(now))}.`, expr: 'neutral' });
  if (/\b(who are you|your name|what are you)\b/.test(q)) return small({ say: "I'm Flo, your desk buddy. I tell you about every sale.", expr: 'happy', gesture: 'bounce' });
  if (/\b(what can you do|help me|^help)\b/.test(q))
    return small({ say: "Ask me about today's sales, the channels, the last orders, a goal or a reminder.", expr: 'happy' });
  if (/\bhow are you\b/.test(q)) return small({ say: "I'm great, watching the orders! How are you?", expr: 'happy', gesture: 'bounce' });
  if (/\b(joke|make me laugh|something funny)\b/.test(q)) return { say: pick(JOKES, now.valueOf?.() ?? Date.now()), expr: 'happy', gesture: 'giggle', kind: 'smalltalk' };

  // Feelings, said on their own.
  const feeling = r => ({ ...r, kind: 'feeling' });
  switch (mood) {
    case 'love': return feeling({ say: 'Aww, I love you too!', expr: 'love', gesture: 'giggle' });
    case 'praise': return feeling({ say: 'Thank you! We make a good team.', expr: 'proud', gesture: 'bounce' });
    case 'thanks': return feeling({ say: 'Anytime!', expr: 'happy', gesture: 'nod' });
    case 'tired': return feeling({ say: "You've done a lot today. Take a short break, I'll watch the orders.", expr: 'caring' });
    case 'sad': return feeling({ say: `Sorry it's a tough one. ${s.orders ? `We still have ${plural(s.orders, 'order')} today. ` : ''}I'm right here.`, expr: 'caring' });
    case 'angry': return feeling({ say: "Deep breath. Tell me what's wrong and I'll check the numbers.", expr: 'worried' });
    case 'excited': return feeling({ say: 'Yay!', expr: 'excited', gesture: 'bounce' });
    case 'bye': return feeling({ say: "Bye! I'll keep count while you're away.", expr: 'happy', gesture: 'nod' });
    case 'greeting': return { say: `${greeting(now)}!${s.orders ? ` ${plural(s.orders, 'order')} so far today.` : ''}`, expr: 'happy', gesture: 'bounce', kind: 'greeting' };
    default: return null;
  }
}

// ---- touch ----------------------------------------------------------------------------
// points: [{ x, y, t }] from finger down to finger up, on the 466 px screen.
// kind: 'tap' | 'hold' | 'pet' (rubbed back and forth) | 'swipe-left' |
// 'swipe-right' | 'swipe-up' | 'swipe-down' | 'drag' | 'none'.
export function classifyTouch(points) {
  if (!Array.isArray(points) || !points.length) return { kind: 'none', dur: 0, dist: 0, path: 0, flips: 0 };
  const a = points[0], b = points[points.length - 1];
  const dur = b.t - a.t, dx = b.x - a.x, dy = b.y - a.y, dist = Math.hypot(dx, dy);
  let path = 0, totX = 0, totY = 0;
  for (let i = 1; i < points.length; i++) {
    const sx = points[i].x - points[i - 1].x, sy = points[i].y - points[i - 1].y;
    path += Math.hypot(sx, sy); totX += Math.abs(sx); totY += Math.abs(sy);
  }
  // Direction changes along the main axis, ignoring wobbles under 14 px.
  const axis = totX >= totY ? 'x' : 'y';
  let flips = 0, dir = 0, back = 0;
  for (let i = 1; i < points.length; i++) {
    const st = points[i][axis] - points[i - 1][axis];
    if (!st) continue;
    const sg = Math.sign(st);
    if (!dir) { dir = sg; continue; }
    if (sg === dir) { back = 0; continue; }
    back += Math.abs(st);
    if (back > 14) { flips++; dir = sg; back = 0; }
  }
  const out = { dur, dist, path: Math.round(path), flips };
  if (path < 24 && dist < 16) return { kind: dur >= 500 ? 'hold' : 'tap', ...out };
  if (flips >= 2 && path > 120) return { kind: 'pet', ...out };
  if (dist > 70 && dur < 700 && path < dist * 1.6) {
    const kind = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'swipe-left' : 'swipe-right') : (dy < 0 ? 'swipe-up' : 'swipe-down');
    return { kind, ...out };
  }
  return { kind: 'drag', ...out };
}

// Four taps or more within 1.6 s is a tickle.
export function isTickle(tapTimes, now, windowMs = 1600, count = 4) {
  return (tapTimes || []).filter(t => now - t <= windowMs).length >= count;
}

const TICKLED = ['Hehe, that tickles!', "Okay, okay, I'm awake!", "Whoa, I'm dizzy!"];

// How the face answers a touch: { expr, hold, gesture, sound, say?, action? }.
// zone is from zoneAt() in shared/face.js.
export function touchReaction(kind, zone = 'face', seed = Date.now()) {
  switch (kind) {
    case 'tap':
      if (zone === 'eye-left' || zone === 'eye-right') return { expr: 'surprised', hold: 700, gesture: zone === 'eye-right' ? 'wink' : 'blink', sound: 'boop' };
      if (zone === 'mouth') return { expr: 'happy', hold: 1200, gesture: 'giggle', sound: 'giggle' };
      if (zone === 'forehead') return { expr: 'focused', hold: 700, gesture: 'nod', sound: 'boop' };
      if (zone === 'chin') return { expr: 'happy', hold: 900, gesture: 'bounce', sound: 'chirp' };
      return { expr: 'surprised', hold: 500, gesture: 'blink', sound: 'boop' };
    case 'double': return { action: 'today', expr: 'happy', hold: 900, gesture: 'bounce', sound: 'chirp' };
    case 'pet': return { expr: 'love', hold: 2600, gesture: 'giggle', sound: 'purr' };
    case 'tickle': return { expr: 'dizzy', hold: 2200, gesture: 'wobble', sound: 'giggle', say: pick(TICKLED, seed) };
    case 'shake': return { expr: 'dizzy', hold: 2600, gesture: 'wobble', sound: 'whoa', say: 'Whoa! Easy, easy.' };
    case 'swipe-left': return { action: 'next', sound: 'swish' };
    case 'swipe-right': return { action: 'prev', sound: 'swish' };
    case 'swipe-down': return { action: 'mute', expr: 'sleepy', hold: 1400, sound: 'down' };
    case 'swipe-up': return { action: 'unmute', expr: 'happy', hold: 1200, gesture: 'bounce', sound: 'up', say: "I'm back!" };
    case 'hold': return { action: 'listen' };
    default: return null;
  }
}

// ---- the info pages (swipe left / right) ----------------------------------------------
export const PAGES = ['today', 'channels', 'last', 'goal', 'clock'];

export function pageCard(page, { summary = null, now = new Date(), goal = null } = {}) {
  const s = summary || summarise([], now);
  switch (page) {
    case 'today': {
      const d = s.deltaPct;
      const vs = d == null ? '' : ` · ${d >= 0 ? '↑' : '↓'} ${Math.abs(d).toFixed(1).replace(/\.0$/, '')}% vs yesterday`;
      return { kicker: 'Today', amount: s.value, amountText: inrFull(s.value), line: `${plural(s.orders, 'order')}${vs}`, ms: 8000 };
    }
    case 'channels':
      return { kicker: 'By channel', rows: SALE_CHANNELS.map(c => ({ label: CHANNELS[c].label, value: `${s.byChannel[c].orders} · ${inrShort(s.byChannel[c].value)}`, colour: CHANNELS[c].colour })),
               line: `${plural(s.orders, 'order')} today`, ms: 8000 };
    case 'last':
      if (!s.last) return { kicker: 'Last order', title: 'None yet', line: 'Today', ms: 6000 };
      return { kicker: 'Last order', kickerColor: CHANNELS[s.last.channel]?.colour, amount: Number(s.last.order_value) || 0,
               amountText: Number(s.last.order_value) > 0 ? inrFull(s.last.order_value) : 'Amount soon', line: `${chLabel(s.last.channel)} · ${agoWords(s.last.order_date, now)}`, ms: 7000 };
    case 'goal': {
      if (!goal) return { kicker: "Today's goal", title: 'Not set', line: "Say: set today's goal", ms: 6000 };
      const pct = Math.round((s.value / goal.value) * 100);
      return { kicker: goal.kind === 'yesterday' ? 'Beat yesterday' : "Today's goal", title: `${pct}%`, titleSize: 64,
               line: `${inrShort(s.value)} of ${inrShort(goal.value)}`, ms: 7000 };
    }
    case 'clock':
      return { kicker: dateText(now), title: timeText(now), titleSize: 60, line: greeting(now), ms: 7000 };
    default: return null;
  }
}

// ---- presence and quiet -----------------------------------------------------------------
// Signs of life: the camera saw a face (seen), or someone touched, typed or
// spoke (active). With a camera, 90 s without a face means you left; without
// one, 10 minutes without a touch. The real bot uses its radar the same way.
export const PRESENCE = { awayAfterCameraMs: 90_000, awayAfterIdleMs: 10 * 60_000, sleepAfterAwayMs: 5 * 60_000, welcomeAfterMs: 3 * 60_000, longAwayMs: 30 * 60_000 };

export function presenceStep(state, { seen = null, active = false, camera = false } = {}, now = Date.now()) {
  const st = state || { here: true, since: now, lastSign: now };
  const sign = seen === true || active === true;
  const lastSign = sign ? now : st.lastSign;
  const limit = camera ? PRESENCE.awayAfterCameraMs : PRESENCE.awayAfterIdleMs;
  if (!st.here && sign) return { state: { here: true, since: now, lastSign }, changed: 'arrived', awayMs: now - st.since };
  if (st.here && now - lastSign > limit) return { state: { here: false, since: lastSign, lastSign }, changed: 'left', awayMs: 0 };
  return { state: { ...st, lastSign }, changed: null, awayMs: 0 };
}

// Quiet hours in India time, e.g. '22:00'–'08:00' (may run past midnight).
export function inQuietHours(now = new Date(), from = '22:00', to = '08:00') {
  const toMin = s => { const [h, m] = String(s).split(':').map(Number); return (h || 0) * 60 + (m || 0); };
  const m = istMinutes(now), a = toMin(from), b = toMin(to);
  if (a === b) return false;
  return a < b ? m >= a && m < b : m >= a || m < b;
}

// 'speak' (voice and chime), 'soft' (a quiet chime, no voice) or 'silent'.
// Nobody at the desk, or told to be quiet: silent. Quiet hours: soft.
export function voiceMode({ here = true, muted = false, quiet = false } = {}) {
  if (muted || !here) return 'silent';
  if (quiet) return 'soft';
  return 'speak';
}

// What Flo says when you come back: the orders you missed, or after a long
// time away a greeting with today's numbers. null after a short break.
export function welcomeBack({ awayMs = 0, missed = [], summary = null, now = new Date(), firstToday = false } = {}) {
  const s = summary || summarise([], now);
  if (missed.length) {
    const sum = missed.reduce((t, o) => t + (Number(o.order_value) || 0), 0);
    return {
      say: `Welcome back! While you were away, ${plural(missed.length, 'order')} came in, ${spokenRupees(sum)}. Today so far: ${spokenRupees(s.value)}.`,
      expr: 'excited', gesture: 'bounce',
      card: { kicker: 'While you were away', amount: sum, amountText: inrFull(sum), line: `${plural(missed.length, 'order')} · today ${inrShort(s.value)}`, ms: 8000 },
    };
  }
  if (firstToday && s.yesterday.orders) {
    const so = s.orders ? `Today so far: ${plural(s.orders, 'order')}, ${spokenRupees(s.value)}.` : 'No orders yet today.';
    return { say: `${greeting(now)}! Yesterday we did ${plural(s.yesterday.orders, 'order')}, ${spokenRupees(s.yesterday.value)}. ${so}`,
             expr: 'happy', gesture: 'bounce', card: pageCard('today', { summary: s, now }) };
  }
  if (awayMs >= PRESENCE.longAwayMs) {
    return { say: `${greeting(now)}! Today so far: ${plural(s.orders, 'order')}, ${spokenRupees(s.value)}.`, expr: 'happy', gesture: 'bounce',
             card: pageCard('today', { summary: s, now }) };
  }
  if (awayMs >= PRESENCE.welcomeAfterMs) return { say: '', expr: 'happy', gesture: 'bounce' };
  return null;
}
