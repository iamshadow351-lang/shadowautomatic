'use strict';
const { normalizeTxid } = require('./smsParser/util');

const DEFAULTS = {
  clockSkewMs: 2 * 60 * 1000,        // phone aur server ki ghadi mein itna farak chalega
  maxAutoAmount: Infinity,           // isse bada amount auto-approve nahi, "review" mein jayega
  allowedDepositStatuses: ['pending', 'verifying', 'review', 'expired'], // approved/rejected par kabhi nahi
};
const cents = (x) => Math.round(Number(x) * 100);

// deposit: { status, method, amount, txid, deviceId, createdAt(ms), expiresAt(ms) }
// sms:     { method, amount, txid, deviceId, receivedAt(ms), usedBy|null, depositable }
// Time ka check SMS ke receivedAt (phone ne kab receive kiya) se hota hai, server ne kab process kiya us se nahi.
// Isliye phone offline rehne par bhi, sahi time par aaya SMS baad mein bhi match ho jata hai.
function evaluateMatch(deposit, sms, options) {
  const o = Object.assign({}, DEFAULTS, options);
  const no = (reason) => ({ ok: false, reason });

  if (!deposit || !sms) return no('missing');
  if (!o.allowedDepositStatuses.includes(deposit.status)) return no('deposit_status');
  if (sms.depositable === false) return no('sms_not_depositable');
  if (sms.usedBy) return no('sms_already_used');
  if (deposit.method !== sms.method) return no('method');
  if (!deposit.txid || normalizeTxid(deposit.txid) !== normalizeTxid(sms.txid)) return no('txid');
  if (cents(deposit.amount) !== cents(sms.amount)) return no('amount');
  if (!deposit.deviceId || deposit.deviceId !== sms.deviceId) return no('device');
  if (!(sms.receivedAt >= deposit.createdAt - o.clockSkewMs)) return no('sms_before_deposit');
  if (!(sms.receivedAt <= deposit.expiresAt + o.clockSkewMs)) return no('sms_after_expiry');

  return { ok: true, action: Number(deposit.amount) > o.maxAutoAmount ? 'review' : 'approve' };
}
module.exports = { evaluateMatch, DEFAULTS };
