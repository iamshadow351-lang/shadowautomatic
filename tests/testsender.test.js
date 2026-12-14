'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseSms } = require('../services/smsParser');

const SMS = (amt, tx) => `You have received Tk ${amt}.00 from 01700000000. Ref 1. Fee Tk 0.00. Balance Tk 1,000.00. TrxID ${tx} at 13/12/2026 21:00`;
const NG = (amt, tx) => `Money Received.\nAmount: Tk ${amt}.00\nSender: 01827931025\nRef: N/A\nTxnID: ${tx}\nBalance: Tk 4702.63\n13/12/2026 21:00`;

test.afterEach(() => { delete process.env.GATEWAY_TEST_SENDERS; delete process.env.GATEWAY_TEST_MAX_AMOUNT; });

test('test mode BAND ho (default) to normal number ka SMS ignore', () => {
  assert.equal(parseSms('+8801712345678', SMS(100, 'TEST000001')), null);
});
test('test number (alag format: +880 / 0 / bina 0) se bKash jaisa SMS parse', () => {
  process.env.GATEWAY_TEST_SENDERS = '01712345678:bkash';
  for (const from of ['+8801712345678', '01712345678', '8801712345678']) {
    const r = parseSms(from, SMS(100, 'TEST000001'));
    assert.equal(r.method, 'bkash'); assert.equal(r.amount, 100); assert.equal(r.txid, 'TEST000001'); assert.equal(r.viaTestSender, true);
  }
});
test('doosra (list mein na wala) number abhi bhi ignore', () => {
  process.env.GATEWAY_TEST_SENDERS = '01712345678:bkash';
  assert.equal(parseSms('+8801999999999', SMS(100, 'TEST000002')), null);
});
test('test number se Nagad jaisa SMS', () => {
  process.env.GATEWAY_TEST_SENDERS = '01712345678:bkash,01898765432:nagad';
  const r = parseSms('+8801898765432', NG(100, 'TESTNG01'));
  assert.equal(r.method, 'nagad'); assert.equal(r.amount, 100);
});
test('test number par bada amount (limit 500) ignore; limit env se badal sakte hain', () => {
  process.env.GATEWAY_TEST_SENDERS = '01712345678:bkash';
  assert.equal(parseSms('01712345678', SMS(501, 'TEST000003')), null);
  assert.equal(parseSms('01712345678', SMS(500, 'TEST000004')).amount, 500);
  process.env.GATEWAY_TEST_MAX_AMOUNT = '1000';
  assert.equal(parseSms('01712345678', SMS(800, 'TEST000005')).amount, 800);
});
test('test number se Cash In / OTP / kharab text -> ignore ya depositable nahi', () => {
  process.env.GATEWAY_TEST_SENDERS = '01712345678:bkash';
  assert.equal(parseSms('01712345678', 'Your OTP is 1234'), null);
  const cashIn = parseSms('01712345678', 'Cash In Tk 100.00 from 01355861302 successful. Fee Tk 0.00. Balance Tk 708.25. TrxID DL81K5VDZH at 08/12/2026 18:39.');
  assert.equal(cashIn.depositable, false);
});
test('galat likhi hui env entry crash nahi karti', () => {
  process.env.GATEWAY_TEST_SENDERS = 'abc,:bkash,0171:bkash,01712345678:rocket,,';
  assert.equal(parseSms('01712345678', SMS(100, 'TEST000006')), null);
});
