'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseSms } = require('../services/smsParser');

test('Nagad Send Money (asli screenshot)', () => {
  const r = parseSms('NAGAD', 'Money Received.\nAmount: Tk 4000.00\nSender: 01827931025\nRef: N/A\nTxnID: 76G7I1MO\nBalance: Tk 4702.63\n08/12/2026 11:46');
  assert.equal(r.method, 'nagad'); assert.equal(r.kind, 'sendmoney'); assert.equal(r.amount, 4000);
  assert.equal(r.txid, '76G7I1MO'); assert.equal(r.otherParty, '01827931025'); assert.equal(r.ref, null); assert.equal(r.depositable, true);
});
test('Nagad Cash Out (TrxID label, comma amount)', () => {
  const r = parseSms('NAGAD', 'Cash Out Received.\nAmount: Tk 1,000.00\nCustomer: 01712345678\nCommission: Tk 5.00\nTrxID: AB12CD34\nBalance: Tk 12,000.00\nDate & Time: 09/12/2026 10:15');
  assert.equal(r.kind, 'cashout'); assert.equal(r.amount, 1000); assert.equal(r.txid, 'AB12CD34'); assert.equal(r.smsTime, '09/12/2026 10:15');
});
test('Nagad Merchant Payment (ek line)', () => {
  const r = parseSms('NAGAD', 'Payment Received. Amount: Tk 500.00. Customer: 01712345678. Ref: 1. TxnID: 72A1B2C3. Balance: Tk 2,500.00. 09/12/2026 03:00');
  assert.equal(r.kind, 'merchant'); assert.equal(r.amount, 500); assert.equal(r.txid, '72A1B2C3'); assert.equal(r.ref, '1');
});
test('Nagad Cash In pehchana jata hai par depositable nahi', () => {
  const r = parseSms('NAGAD', 'Cash In Received.\nAmount: Tk 1000.00\nUddokta: 01349326444\nTxnID: 76GAGAI1\nBalance: 1124.82\n08/12/2026 19:01');
  assert.equal(r.kind, 'cashin'); assert.equal(r.depositable, false);
});
test('bKash received (template format)', () => {
  const r = parseSms('bKash', 'You have received Tk 500.00 from 01712345678. Ref 1. Fee Tk 0.00. Balance Tk 1,708.25. TrxID DL81K5VDZH at 09/12/2026 10:05');
  assert.equal(r.method, 'bkash'); assert.equal(r.kind, 'received'); assert.equal(r.amount, 500);
  assert.equal(r.txid, 'DL81K5VDZH'); assert.equal(r.depositable, true);
});
test('bKash: naam wala sender, khali Ref', () => {
  const r = parseSms('bKash', 'You have received Tk 1,000.00 from Rahim Store 01812345678. Ref . Fee Tk 0.00. Balance Tk 9,000.00. TrxID CF12AB34CD at 09/12/2026 11:30');
  assert.equal(r.amount, 1000); assert.equal(r.otherParty, '01812345678'); assert.equal(r.ref, null);
});
test('bKash Cash In (asli SMS) depositable nahi', () => {
  const r = parseSms('bKash', 'Cash In Tk 500.00 from 01355861302 successful. Fee Tk 0.00. Balance Tk 708.25. TrxID DL81K5VDZH at 08/12/2026 18:39. Download App: https://bKa.sh/8app');
  assert.equal(r.kind, 'cashin'); assert.equal(r.depositable, false);
});
test('OTP / anjaan sender / galat sender-text ignore', () => {
  assert.equal(parseSms('bKash', 'Your OTP is 1234'), null);
  assert.equal(parseSms('NAGAD', 'Your OTP is 1234'), null);
  // fake: koi normal number "You have received Tk..." bheje -> sender anjaan -> ignore
  assert.equal(parseSms('+8801700000000', 'You have received Tk 500.00 from 01712345678. Ref 1. Fee Tk 0.00. Balance Tk 1.00. TrxID DL81K5VDZH at 09/12/2026 10:05'), null);
  // bKash sender par Nagad jaisa text -> bKash parser nahi samjhega
  assert.equal(parseSms('bKash', 'Money Received.\nAmount: Tk 4000.00\nSender: 01827931025\nTxnID: 76G7I1MO'), null);
});
test('TxID lowercase/space wala bhi normalize', () => {
  const r = parseSms('bKash', 'You have received Tk 50.00 from 01712345678. Ref 1. Fee Tk 0.00. Balance Tk 1.00. TrxID dl81k5vdzh at 09/12/2026 10:05');
  assert.equal(r.txid, 'DL81K5VDZH');
});
