'use strict';
const { num, clean, normalizeTxid } = require('./util');

// Nagad: har type ka SMS alag shabd se shuru hota hai (asli SMS screenshots se).
const KINDS = [
  { re: /^Money Received\./i,    kind: 'sendmoney', who: 'Sender',   depositable: true  },
  { re: /^Cash Out Received\./i, kind: 'cashout',   who: 'Customer', depositable: true  },
  { re: /^Payment Received\./i,  kind: 'merchant',  who: 'Customer', depositable: true  },
  { re: /^Cash In Received\./i,  kind: 'cashin',    who: 'Uddokta',  depositable: false },
];

function parseNagad(text) {
  const t = clean(text);
  const k = KINDS.find((x) => x.re.test(t));
  if (!k) return null;
  const amount = t.match(/Amount:\s*Tk\s*([\d,]+(?:\.\d+)?)/i);
  const txid = t.match(/(?:TxnID|TrxID):\s*([A-Za-z0-9]{6,14})/i);
  if (!amount || !txid) return null;
  const who = t.match(new RegExp(k.who + ':\\s*(01[\\dX]{9})', 'i'));
  const ref = t.match(/Ref:\s*([^\s.]+)/i);
  const time = t.match(/(\d{2}\/\d{2}\/\d{4}\s+\d{2}:\d{2})/);
  return { method: 'nagad', kind: k.kind, depositable: k.depositable, amount: num(amount[1]),
           otherParty: who ? who[1] : null, ref: ref && ref[1] !== 'N/A' ? ref[1] : null,
           txid: normalizeTxid(txid[1]), smsTime: time ? time[1] : null };
}
module.exports = { parseNagad };
