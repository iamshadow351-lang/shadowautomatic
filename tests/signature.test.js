'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { computeSignature, verifySignature, deviceAuth } = require('../middleware/verifySignature');

test('RFC 4231 test case 2 (wahi vector jo Android app ke test mein hai)', () => {
  assert.equal(computeSignature('Jefe', 'what do ya want for nothing?'),
    '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843');
});
test('sahi signature pass, galat/tampered/khali fail', () => {
  const body = Buffer.from('{"deviceId":"phone1","text":"hi"}');
  const sig = computeSignature('s3cret', body);
  assert.equal(verifySignature('s3cret', body, sig), true);
  assert.equal(verifySignature('s3cret', body, sig.toUpperCase()), true);
  assert.equal(verifySignature('wrong', body, sig), false);
  assert.equal(verifySignature('s3cret', Buffer.from('{"deviceId":"phone1","text":"ho"}'), sig), false);
  assert.equal(verifySignature('s3cret', body, undefined), false);
  assert.equal(verifySignature('s3cret', body, 'abc'), false);
  assert.equal(verifySignature('', body, sig), false);
});
test('deviceAuth middleware: 401 / next()', async () => {
  const mw = deviceAuth(async (id) => (id === 'phone1' ? 'k' : null));
  const body = { deviceId: 'phone1', text: 'x' };
  const raw = Buffer.from(JSON.stringify(body));
  const mk = (sig, b = body) => ({ body: b, rawBody: raw, get: () => sig });
  const res = () => { const r = { code: 0, status(c) { r.code = c; return r; }, json() { return r; } }; return r; };
  let called = 0;
  await mw(mk(computeSignature('k', raw)), res(), () => called++);
  assert.equal(called, 1);
  const bad = res(); await mw(mk('0'.repeat(64)), bad, () => called++); assert.equal(bad.code, 401);
  const unknown = res(); await mw(mk('x', { deviceId: 'nope' }), unknown, () => called++); assert.equal(unknown.code, 401);
  const noid = res(); await mw(mk('x', {}), noid, () => called++); assert.equal(noid.code, 401);
  assert.equal(called, 1);
});
