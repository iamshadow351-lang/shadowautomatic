'use strict';
const { num, clean, normalizeTxid } = require('./util');

// bKash receiver SMS (Send Money / Merchant Payment / Cash Out teeno "You have received Tk" se shuru).
// Format bKash ke official template se; asli SMS se confirm karna baaki hai.
const RECEIVED = /^You have received Tk\s*([\d,]+(?:\.\d+)?)\s+from\s+(.+?)\.\s*Ref\s*(.*?)\.\s*Fee Tk\s*[\d,.]+\.\s*Balance Tk\s*[\d,.]+\.\s*TrxID\s+([A-Za-z0-9]{8,12})\s+at\s+(\d{2}\/\d{2}\/\d{4}\s+\d{2}:\d{2})/i;
// Cash In (agent ne aapke account mein cash dala): deposit type nahi, ignore hoga
const CASH_IN = /^Cash In Tk\s*([\d,]+(?:\.\d+)?)\s+from\s+(01\d{9}).*?TrxID\s+([A-Za-z0-9]{8,12})\s+at\s+(\d{2}\/\d{2}\/\d{4}\s+\d{2}:\d{2})/i;

function parseBkash(text) {
  const t = clean(text);
  let m = t.match(RECEIVED);
  if (m) {
    const phone = (m[2].match(/01\d{9}/) || [null])[0];
    return { method: 'bkash', kind: 'received', depositable: true, amount: num(m[1]),
             otherParty: phone, ref: m[3] || null, txid: normalizeTxid(m[4]), smsTime: m[5] };
  }
  m = t.match(CASH_IN);
  if (m) {
    return { method: 'bkash', kind: 'cashin', depositable: false, amount: num(m[1]),
             otherParty: m[2], ref: null, txid: normalizeTxid(m[3]), smsTime: m[4] };
  }
  return null;
}
module.exports = { parseBkash };
