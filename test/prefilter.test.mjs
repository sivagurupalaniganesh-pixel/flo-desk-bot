// What a message asks for before any AI sees it, and the details taken out (shared/prefilter.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prefilter, redact } from '../shared/prefilter.js';

test('prefilter flags quiet, change requests, customer questions and reminders', () => {
  assert.deepEqual(prefilter('Flo, be quiet'), { quiet: true, write: false, customer: false, reminder: false });
  assert.deepEqual(prefilter('cancel the amazon order'), { quiet: false, write: true, customer: false, reminder: false });
  assert.deepEqual(prefilter("what's the buyer's phone number"), { quiet: false, write: false, customer: true, reminder: false });
  assert.deepEqual(prefilter('remind me to cancel the amazon order'), { quiet: false, write: false, customer: false, reminder: true });
  assert.deepEqual(prefilter('why is it so quiet today'), { quiet: false, write: false, customer: false, reminder: false });
});

test('redact: emails, mobiles, long digit runs and PIN codes', () => {
  const cases = [
    ['Mail riya.k@example.co.in today', 'Mail [email] today'],
    ['Call 9876543210', 'Call [number]'],
    ['Call +91 98765 43210 or 098765-43210', 'Call [number] or [number]'],
    ['Call +919876543210.', 'Call [number].'],
    ['Account 123456789012', 'Account [number]'],
    ['Ship to pincode 600 042, pin: 641001', 'Ship to pincode [pincode], pin: [pincode]'],
    ['We sold 41,870 rupees in 23 orders, ending 4821', 'We sold 41,870 rupees in 23 orders, ending 4821'],
    ['The helpline is 14416, and 600042 is just a number', 'The helpline is 14416, and 600042 is just a number'],
    ['Order 408-1234567-9876543', 'Order 408-1234567-9876543'],
  ];
  for (const [t, want] of cases) assert.equal(redact(t), want, t);
});
