'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { evaluateMatch } = require('../services/matchRules');

const T0 = Date.parse('2026-12-13T10:00:00Z');
const dep = (o = {}) => ({ status: 'verifying', method: 'bkash', amount: 500, txid: 'DL81K5VDZH', deviceId: 'phone1', createdAt: T0, expiresAt: T0 + 15 * 60000, ...o });
const sms = (o = {}) => ({ method: 'bkash', amount: 500, txid: 'DL81K5VDZH', deviceId: 'phone1', receivedAt: T0 + 3 * 60000, usedBy: null, depositable: true, ...o });

test('sab sahi -> approve', () => assert.deepEqual(evaluateMatch(dep(), sms()), { ok: true, action: 'approve' }));
test('txid lowercase / space bhi chalega', () => assert.equal(evaluateMatch(dep({ txid: ' dl81 k5vdzh ' }), sms()).ok, true));
test('amount 499.99 ya 500.01 -> nahi', () => {
  assert.equal(evaluateMatch(dep(), sms({ amount: 499.99 })).reason, 'amount');
  assert.equal(evaluateMatch(dep(), sms({ amount: 500.01 })).reason, 'amount');
});
test('500 vs 500.00 (float) -> match', () => assert.equal(evaluateMatch(dep({ amount: '500.00' }), sms({ amount: 500 })).ok, true));
test('galat txid / method / device', () => {
  assert.equal(evaluateMatch(dep(), sms({ txid: 'XXXXXXXXXX' })).reason, 'txid');
  assert.equal(evaluateMatch(dep(), sms({ method: 'nagad' })).reason, 'method');
  assert.equal(evaluateMatch(dep(), sms({ deviceId: 'phone2' })).reason, 'device');
});
test('SMS pehle se use ho chuka -> nahi (double credit nahi)', () => assert.equal(evaluateMatch(dep(), sms({ usedBy: 'D9' })).reason, 'sms_already_used'));
test('Cash In wala SMS kabhi deposit nahi banega', () => assert.equal(evaluateMatch(dep(), sms({ depositable: false })).reason, 'sms_not_depositable'));
test('purana SMS (deposit se pehle ka) -> nahi; 2 min ghadi ka farak chalega', () => {
  assert.equal(evaluateMatch(dep(), sms({ receivedAt: T0 - 10 * 60000 })).reason, 'sms_before_deposit');
  assert.equal(evaluateMatch(dep(), sms({ receivedAt: T0 - 60000 })).ok, true);
});
test('15 min ke baad aaya SMS -> nahi; time par aaya par server ko der se mila -> haan', () => {
  assert.equal(evaluateMatch(dep(), sms({ receivedAt: T0 + 20 * 60000 })).reason, 'sms_after_expiry');
  // SMS 14 min par phone ne receive kiya, phone offline tha, deposit 'expired' ho gaya, ab forward hua
  assert.equal(evaluateMatch(dep({ status: 'expired' }), sms({ receivedAt: T0 + 14 * 60000 })).ok, true);
});
test('review wala deposit baad mein SMS aane par approve ho sakta hai', () => assert.equal(evaluateMatch(dep({ status: 'review' }), sms()).ok, true));
test('approved / rejected deposit par kabhi nahi', () => {
  assert.equal(evaluateMatch(dep({ status: 'approved' }), sms()).reason, 'deposit_status');
  assert.equal(evaluateMatch(dep({ status: 'rejected' }), sms()).reason, 'deposit_status');
});
test('bada amount -> review (auto approve nahi)', () => {
  assert.deepEqual(evaluateMatch(dep({ amount: 20000 }), sms({ amount: 20000 }), { maxAutoAmount: 10000 }), { ok: true, action: 'review' });
});
