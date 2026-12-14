'use strict';
const { parseBkash } = require('./bkash');
const { parseNagad } = require('./nagad');

const PARSERS = { bkash: parseBkash, nagad: parseNagad };

// ---- TEST MODE (by default BAND) --------------------------------------------------------
// Jab tumhare paas asli bKash/Nagad nahi hai aur kisi doosre number se bKash jaisa SMS bhejkar
// system test karna hai. .env / Render mein:
//   GATEWAY_TEST_SENDERS=01712345678:bkash,01898765432:nagad
//   GATEWAY_TEST_MAX_AMOUNT=500        (isse bada test SMS ignore, default 500)
// Sirf ye numbers (last 10 digit se pehchane jate hain) bKash/Nagad jaise maane jayenge.
// TEST KHATAM HOTE HI GATEWAY_TEST_SENDERS HATA DO, warna us number se koi bhi nakli deposit bana sakta hai.
const last10 = (s) => String(s || '').replace(/\D/g, '').slice(-10);

function testSenderMap() {
  const raw = process.env.GATEWAY_TEST_SENDERS || '';
  const map = new Map();
  raw.split(',').map((x) => x.trim()).filter(Boolean).forEach((pair) => {
    const [num, method] = pair.split(':').map((x) => (x || '').trim().toLowerCase());
    const key = last10(num);
    if (key.length === 10 && PARSERS[method]) map.set(key, method);
  });
  return map;
}

if (process.env.GATEWAY_TEST_SENDERS) {
  console.warn('⚠️  GATEWAY_TEST_SENDERS chalu hai: test numbers se bKash/Nagad jaise SMS maane jayenge. Test ke baad HATA do.');
}

// from = SMS ka sender (app ke payload ka "from"). Sender pe pehle bharosa, phir text se pehchaan.
function parseSms(from, text) {
  const f = String(from || '').toLowerCase();
  if (f.includes('bkash')) return parseBkash(text);
  if (f.includes('nagad')) return parseNagad(text);

  // Test mode: sirf list mein diya hua number, aur chhote amount tak
  const method = testSenderMap().get(last10(from));
  if (method) {
    const parsed = PARSERS[method](text);
    const max = parseInt(process.env.GATEWAY_TEST_MAX_AMOUNT, 10) || 500;
    if (!parsed || parsed.amount > max) return null;
    return Object.assign({}, parsed, { viaTestSender: true });
  }
  return null; // anjaan sender: ignore (text se guess nahi karte, fake SMS se bachne ke liye)
}
module.exports = { parseSms, parseBkash, parseNagad };
