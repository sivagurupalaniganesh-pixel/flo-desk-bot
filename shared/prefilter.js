// shared/prefilter.js: what a message asks for before any AI sees it, and the
// personal details taken out of every text that goes to an AI provider.
//
// Exports: prefilter(text) → { quiet, write, customer, reminder }, redact(text)
import { cleanHeard, QUIET_CMD, WRITE, CUSTOMER, IS_REMINDER } from './logic.js';

export function prefilter(text) {
  const q = cleanHeard(text);
  return { quiet: QUIET_CMD.test(q), write: WRITE.test(q), customer: CUSTOMER.test(q), reminder: IS_REMINDER.test(q) };
}

// Emails, Indian mobile numbers (with or without +91 or 0), any run of 10 or
// more digits, and a PIN code said after "pin" or "pincode" become placeholders.
export function redact(text) {
  return String(text ?? '')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]')
    .replace(/(?<![\w+])(?:\+?91[\s-]?|0)?[6-9]\d{4}[\s-]?\d{5}(?!\d)/g, '[number]')
    .replace(/\d{10,}/g, '[number]')
    .replace(/\b(pin\s*code|pincode|pin)(\s*(?:is|no\.?|number|:|-)?\s*)(\d{3}\s?\d{3})(?!\d)/gi, '$1$2[pincode]');
}
