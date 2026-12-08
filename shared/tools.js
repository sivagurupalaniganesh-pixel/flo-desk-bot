// shared/tools.js: the six things Flo's AI may do, as tool definitions both
// providers accept in strict mode, with the range checks the schemas cannot
// carry. The hub runs them (server/brain/tools.js); none of them touches Cflow.
//
// Strict-portable schemas: every property is listed in required, optional
// values are anyOf [{type: X}, {type: 'null'}], additionalProperties is false,
// and there is no min, max, pattern or format. validateInput() checks ranges.
//
// Exports: TOOLS, TOOL_NAMES, MEMORY_KINDS, validateInput, strictProblems, goalResult,
//          dueIst, memoryNotAllowed, LIMITS
import { spokenRupees, istDay, addDays, timeText } from './logic.js';

export const MEMORY_KINDS = ['preference', 'person', 'routine', 'business', 'date', 'other'];
export const LIMITS = {
  goalMin: 1000, goalMax: 1_000_000_000, quietMin: 5, quietMax: 240, recallMax: 100, factMax: 200,
  reminderTextMax: 200, inMinutesMax: 1440, atDaysMax: 60, memoriesMax: 200, remindersMax: 50,
};

const nullable = schema => ({ anyOf: [schema, { type: 'null' }] });
const obj = properties => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });

export const TOOLS = [
  {
    name: 'forget',
    description: "Delete what Flo remembers: one memory by id, the memories matching a query, or all of them. Deleting all needs the owner's clear yes first; then set confirmed to true.",
    schema: obj({
      scope: { type: 'string', enum: ['one', 'matching', 'all'], description: 'one: by id; matching: by query; all: everything' },
      id: nullable({ type: 'string', description: 'The memory id, for scope one' }),
      query: nullable({ type: 'string', description: 'Words to match, for scope matching' }),
      confirmed: { type: 'boolean', description: 'True only after the owner said yes to deleting everything' },
    }),
  },
  {
    name: 'goal',
    description: "Read, set or clear today's sales goal in rupees. Use get to hear how far along today is.",
    schema: obj({
      action: { type: 'string', enum: ['get', 'set', 'clear'] },
      value_rupees: nullable({ type: 'integer', description: 'Whole rupees, for set: 1,000 to 100 crore' }),
    }),
  },
  {
    name: 'quiet',
    description: 'Mute Flo, unmute it, or snooze it for a number of minutes (5 to 240).',
    schema: obj({
      action: { type: 'string', enum: ['mute', 'unmute', 'snooze'] },
      minutes: nullable({ type: 'integer', description: 'For snooze (and optionally mute): 5 to 240' }),
    }),
  },
  {
    name: 'recall',
    description: 'Look through what Flo remembers about the owner. An empty query gives the newest.',
    schema: obj({ query: { type: 'string', description: 'A few words, at most 100 characters' } }),
  },
  {
    name: 'remember',
    description: 'Keep a lasting fact about the owner, only when asked or when it is clearly worth keeping. Never passwords, OTPs, bank or card numbers, health details or anyone\'s contact details.',
    schema: obj({
      fact: { type: 'string', description: "One short sentence, at most 200 characters, e.g. \"Owner's sister's wedding is on 20 December 2026\"" },
      kind: { type: 'string', enum: MEMORY_KINDS },
      date: nullable({ type: 'string', description: 'YYYY-MM-DD, only for kind date' }),
      asked: { type: 'boolean', description: 'True when the owner asked Flo to remember it' },
    }),
  },
  {
    name: 'reminders',
    description: 'Add, list or cancel the owner\'s reminders. Add takes either in_minutes (1 to 1,440) or at (a date and time in India, within 60 days).',
    schema: obj({
      action: { type: 'string', enum: ['add', 'list', 'cancel'] },
      text: nullable({ type: 'string', description: 'What to remind, for add' }),
      in_minutes: nullable({ type: 'integer', description: 'Minutes from now, for add' }),
      at: nullable(obj({
        date: { type: 'string', description: 'YYYY-MM-DD in India' },
        hour: { type: 'integer', description: '0 to 23' },
        minute: { type: 'integer', description: '0 to 59' },
      })),
      id: nullable({ type: 'string', description: 'The reminder id, for cancel' }),
    }),
  },
];
export const TOOL_NAMES = TOOLS.map(t => t.name);

// ---- checks ------------------------------------------------------------------------------
const BANNED = new Set(['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'minLength', 'maxLength', 'pattern', 'format',
  'minItems', 'maxItems', 'uniqueItems', 'minProperties', 'maxProperties', 'multipleOf', 'default', 'oneOf', 'allOf', 'not', '$ref']);

// What keeps a schema from being strict-portable (an empty list when nothing does).
export function strictProblems(schema, path = '$') {
  const p = [];
  if (!schema || typeof schema !== 'object') return [`${path}: not a schema`];
  for (const k of Object.keys(schema)) if (BANNED.has(k)) p.push(`${path}: ${k} is not allowed`);
  if (Array.isArray(schema.type)) p.push(`${path}: type lists are not allowed; use anyOf with null`);
  if (schema.anyOf) {
    if (!Array.isArray(schema.anyOf)) p.push(`${path}: anyOf is not a list`);
    else schema.anyOf.forEach((s, i) => p.push(...strictProblems(s, `${path}.anyOf[${i}]`)));
  }
  if (schema.type === 'object') {
    if (schema.additionalProperties !== false) p.push(`${path}: additionalProperties is not false`);
    const props = Object.keys(schema.properties || {});
    const req = schema.required || [];
    for (const k of props) if (!req.includes(k)) p.push(`${path}: ${k} is not required`);
    for (const k of req) if (!props.includes(k)) p.push(`${path}: required ${k} is not a property`);
    for (const k of props) p.push(...strictProblems(schema.properties[k], `${path}.${k}`));
  }
  if (schema.type === 'array') p.push(...strictProblems(schema.items, `${path}[]`));
  if (!schema.type && !schema.anyOf && !schema.enum) p.push(`${path}: no type`);
  return p;
}

const isInt = x => Number.isSafeInteger(x);
const text = x => (typeof x === 'string' ? x.trim() : '');
const isDay = x => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x) && istDayOk(x);
function istDayOk(d) {
  const t = new Date(`${d}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d;
}

// Checks a tool call's input against its schema's shape and the ranges in code:
// { ok: true, value } (trimmed) or { ok: false, error }.
export function validateInput(name, input, now = new Date()) {
  const tool = TOOLS.find(t => t.name === name);
  if (!tool) return { ok: false, error: `unknown tool ${name}` };
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, error: 'input is not an object' };
  const keys = Object.keys(tool.schema.properties);
  for (const k of Object.keys(input)) if (!keys.includes(k)) return { ok: false, error: `${k} is not a field of ${name}` };
  const bad = error => ({ ok: false, error });
  const v = { ...input };
  for (const k of keys) if (!(k in v)) v[k] = null;
  switch (name) {
    case 'forget':
      if (!['one', 'matching', 'all'].includes(v.scope)) return bad('scope is not one, matching or all');
      if (typeof v.confirmed !== 'boolean') return bad('confirmed is not true or false');
      if (v.scope === 'one' && !text(v.id)) return bad('scope one needs an id');
      if (v.scope === 'matching' && !text(v.query)) return bad('scope matching needs a query');
      return { ok: true, value: { scope: v.scope, id: text(v.id) || null, query: text(v.query) || null, confirmed: v.confirmed } };
    case 'goal':
      if (!['get', 'set', 'clear'].includes(v.action)) return bad('action is not get, set or clear');
      if (v.action === 'set') {
        if (!isInt(v.value_rupees)) return bad('set needs value_rupees as whole rupees');
        if (v.value_rupees < LIMITS.goalMin || v.value_rupees > LIMITS.goalMax) return bad('value_rupees is not between 1,000 and 100 crore');
      } else if (v.value_rupees != null && !isInt(v.value_rupees)) return bad('value_rupees is not whole rupees');
      return { ok: true, value: { action: v.action, value_rupees: v.action === 'set' ? v.value_rupees : null } };
    case 'quiet':
      if (!['mute', 'unmute', 'snooze'].includes(v.action)) return bad('action is not mute, unmute or snooze');
      if (v.action === 'snooze' && v.minutes == null) return bad('snooze needs minutes');
      if (v.minutes != null && (!isInt(v.minutes) || v.minutes < LIMITS.quietMin || v.minutes > LIMITS.quietMax)) return bad('minutes is not between 5 and 240');
      return { ok: true, value: { action: v.action, minutes: v.action === 'unmute' ? null : v.minutes ?? null } };
    case 'recall':
      if (typeof v.query !== 'string') return bad('query is not text');
      if (v.query.length > LIMITS.recallMax) return bad('query is over 100 characters');
      return { ok: true, value: { query: v.query.trim() } };
    case 'remember':
      if (!text(v.fact)) return bad('fact is empty');
      if (!MEMORY_KINDS.includes(v.kind)) return bad(`kind is not one of ${MEMORY_KINDS.join(', ')}`);
      if (typeof v.asked !== 'boolean') return bad('asked is not true or false');
      if (v.kind === 'date' && !isDay(v.date)) return bad('kind date needs date as YYYY-MM-DD');
      if (v.kind !== 'date' && v.date != null) return bad('date is only for kind date');
      return { ok: true, value: { fact: text(v.fact).replace(/\s+/g, ' '), kind: v.kind, date: v.kind === 'date' ? v.date : null, asked: v.asked } };
    case 'reminders': {
      if (!['add', 'list', 'cancel'].includes(v.action)) return bad('action is not add, list or cancel');
      if (v.action === 'cancel') {
        if (!text(v.id)) return bad('cancel needs an id');
        return { ok: true, value: { action: 'cancel', id: text(v.id) } };
      }
      if (v.action === 'list') return { ok: true, value: { action: 'list' } };
      if (!text(v.text)) return bad('add needs text');
      if (text(v.text).length > LIMITS.reminderTextMax) return bad('text is over 200 characters');
      if ((v.in_minutes == null) === (v.at == null)) return bad('add needs either in_minutes or at');
      const nowMs = new Date(now).getTime();
      let dueAt;
      if (v.in_minutes != null) {
        if (!isInt(v.in_minutes) || v.in_minutes < 1 || v.in_minutes > LIMITS.inMinutesMax) return bad('in_minutes is not between 1 and 1,440');
        dueAt = nowMs + v.in_minutes * 60_000;
      } else {
        const a = v.at;
        if (!a || typeof a !== 'object' || !isDay(a.date) || !isInt(a.hour) || a.hour < 0 || a.hour > 23 || !isInt(a.minute) || a.minute < 0 || a.minute > 59)
          return bad('at is not a date, hour (0 to 23) and minute (0 to 59)');
        dueAt = Date.parse(`${a.date}T${String(a.hour).padStart(2, '0')}:${String(a.minute).padStart(2, '0')}:00+05:30`);
        if (dueAt <= nowMs) return bad('at is in the past');
        if (dueAt > nowMs + LIMITS.atDaysMax * 864e5) return bad('at is more than 60 days away');
      }
      return { ok: true, value: { action: 'add', text: text(v.text).replace(/\s+/g, ' '), dueAt } };
    }
    default:
      return bad(`unknown tool ${name}`);
  }
}

// What may never be stored: passwords, OTPs, bank or card numbers, health
// details, anyone's contact details. Returns the reason, or null.
export function memoryNotAllowed(fact) {
  const f = String(fact ?? '').toLowerCase();
  if (/\b(password|passcode|passwd|pin code for|atm pin|\bpin\b|otp|one[- ]time|cvv|login|username|secret key|api key|token)\b/.test(f)) return 'secret';
  if (/\b(account (number|no)|a\/c|ifsc|card number|credit card|debit card|upi id|aadhaar|aadhar|pan (card|number)|passport)\b/.test(f) || /\d{9,}/.test(f)) return 'financial or id';
  if (/\b(diagnos|disease|illness|medicine|medication|prescription|blood (pressure|sugar)|diabetes|depression|anxiety disorder|pregnan|surgery|therapy|hiv|cancer)\w*/.test(f)) return 'health';
  if (/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/.test(f) || /(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}/.test(f) || /\b(phone|mobile|address|whatsapp) (number|no\.?|is)\b/.test(f)) return 'contact';
  return null;
}

// The goal tool's answer.
export function goalResult(summary, goal) {
  const g = Number(goal);
  if (!(g > 0)) return { goal: null };
  const value = Number(summary?.value) || 0;
  const left = Math.max(0, Math.round(g - value));
  return { goal: g, goal_spoken: spokenRupees(g), done_pct: Math.round((value / g) * 100), left_spoken: left > 0 ? spokenRupees(left) : 'nothing, the goal is reached' };
}

// A due time as Flo says it: "6:30 PM today", "9:00 AM tomorrow", "Fri 12 Dec, 10:00 AM".
const dueFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short' });
export function dueIst(ms, now = new Date()) {
  const at = new Date(ms);
  const day = istDay(at), today = istDay(now);
  const t = timeText(at);
  if (day === today) return `${t} today`;
  if (day === addDays(today, 1)) return `${t} tomorrow`;
  return `${dueFmt.format(at).replace(',', '')}, ${t}`;
}
