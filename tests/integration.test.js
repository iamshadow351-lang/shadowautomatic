'use strict';
// Asli MongoDB par poora flow. Chalane ke liye:  MONGO_TEST_URL=mongodb://127.0.0.1:27017 node --test tests/integration.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot } = require('./helpers/setup');

const SECRET = 's3cret-s3cret-s3cret-s3cret-s3cret';
const HB = 'hb-token-123';
const minAgo = (n) => new Date(Date.now() - n * 60000);
// createdAt Mongoose mein immutable hota hai, isliye test mein raw collection se badalte hain
const setRaw = (id, set) => ctx.m.MobileDeposit.collection.updateOne({ _id: new ctx.mongoose.Types.ObjectId(String(id)) }, { $set: set });

const bk = (amount, txid, from = 'bKash') => ({
  from,
  text: `You have received Tk ${Number(amount).toFixed(2)} from 01712345678. Ref 1. Fee Tk 0.00. Balance Tk 1,000.00. TrxID ${txid} at 13/12/2026 15:00`,
});
const ng = (amount, txid) => ({
  from: 'NAGAD',
  text: `Money Received.\nAmount: Tk ${Number(amount).toFixed(2)}\nSender: 01827931025\nRef: N/A\nTxnID: ${txid}\nBalance: Tk 4702.63\n13/12/2026 15:00`,
});

let ctx; let seq = 0;
const uid = () => `T${Date.now().toString(36)}${(seq++).toString(36)}`.toUpperCase();

test.before(async () => { ctx = await boot(); });
test.after(async () => { await ctx.close(); });

// Har test ke liye saaf data
async function seed({ online = true, userBalance = 0 } = {}) {
  const { m } = ctx;
  await Promise.all(Object.values(m).map((M) => M.deleteMany({})));
  const mk = (n) => m.User.create({ nickname: n, loginPassword: 'x', invitationCode: 'ABC', totalBalance: userBalance });
  const [alice, bob] = await Promise.all([mk('alice'), mk('bob')]);
  const nums = {};
  for (const [key, method, payType, number] of [
    ['bk', 'bkash', 'sendmoney', '01711000000'],
    ['bkCash', 'bkash', 'cashout', '01711000001'], // phone se juda nahi -> manual
    ['ng', 'nagad', 'sendmoney', '01811000000'],
    ['rk', 'rocket', 'sendmoney', '019110000000'],
  ]) nums[key] = await m.PaymentNumber.create({ method, payType, number });
  const device = await m.GatewayDevice.create({
    deviceId: 'phone1', secret: SECRET, heartbeatToken: HB,
    lastSeen: online ? new Date() : minAgo(60), paymentNumbers: [nums.bk._id, nums.ng._id],
  });
  return { alice, bob, nums, device };
}
const bal = async (u) => (await ctx.m.User.findById(u._id)).totalBalance;
const startDep = async (user, method, payType, amount) =>
  ctx.call('POST', '/api/mobile-deposit/start', { user: user._id, body: { method, payType, amount } });
const submit = (user, id, txid) =>
  ctx.call('POST', `/api/mobile-deposit/${id}/submit`, { user: user._id, body: { txid } });
const status = (user, id) => ctx.call('GET', `/api/mobile-deposit/${id}/status`, { user: user._id });
const hook = (payload, opts) => ctx.sms(SECRET, { deviceId: 'phone1', receivedStamp: Date.now(), sim: 'sim1', battery: 80, ...payload }, opts);

test('available: online phone ke bKash/Nagad dikhte hain; offline phone ke gayab, Rocket bana rahta hai', async () => {
  const s = await seed();
  let r = await ctx.call('GET', '/api/mobile-deposit/available', { user: s.alice._id });
  assert.deepEqual(Object.keys(r.body.available).sort(), ['bkash', 'nagad', 'rocket']);
  assert.deepEqual(r.body.available.bkash.sort(), ['cashout', 'sendmoney']);
  await ctx.m.GatewayDevice.updateOne({}, { $set: { lastSeen: minAgo(60) } });
  r = await ctx.call('GET', '/api/mobile-deposit/available', { user: s.alice._id });
  assert.deepEqual(r.body.available.bkash, ['cashout']);       // juda hua number hat gaya, manual wala raha
  assert.equal(r.body.available.nagad, undefined);
  assert.deepEqual(r.body.available.rocket, ['sendmoney']);
});

test('offline phone ka number start par nahi milta; manual number mil jata hai', async () => {
  const s = await seed({ online: false });
  const r1 = await startDep(s.alice, 'bkash', 'sendmoney', 500);
  assert.equal(r1.status, 400);
  const r2 = await startDep(s.alice, 'bkash', 'cashout', 500);
  assert.equal(r2.status, 201);
});

test('FLOW A: submit pehle, SMS baad mein -> approved, balance +500 ek baar', async () => {
  const s = await seed();
  const st = await startDep(s.alice, 'bkash', 'sendmoney', 500);
  assert.equal(st.status, 201);
  assert.equal(st.body.number, '01711000000');
  const id = st.body.depositId;
  const sub = await submit(s.alice, id, 'DL81K5VDZH');
  assert.equal(sub.body.success, true); assert.equal(sub.body.autoVerify, true);
  assert.equal((await status(s.alice, id)).body.status, 'verifying');
  assert.equal(await bal(s.alice), 0);

  const w = await hook(bk(500, 'DL81K5VDZH'));
  assert.equal(w.status, 200);
  const stt = await status(s.alice, id);
  assert.equal(stt.body.status, 'approved'); assert.equal(stt.body.amount, 500);
  assert.equal(await bal(s.alice), 500);
  const dep = await ctx.m.MobileDeposit.findById(id);
  assert.equal(dep.approvedBy, 'auto'); assert.ok(dep.creditedAt); assert.ok(dep.matchedSms);
  const smsDoc = await ctx.m.SmsLog.findOne({ txid: 'DL81K5VDZH' });
  assert.equal(String(smsDoc.usedBy), id);
  // poora SMS text/balance DB mein nahi
  assert.equal(JSON.stringify(smsDoc.toObject()).includes('Balance'), false);
});

test('FLOW B: SMS pehle, submit baad mein -> submit par hi approved', async () => {
  const s = await seed();
  const id = (await startDep(s.alice, 'nagad', 'sendmoney', 4000)).body.depositId;
  assert.equal((await hook(ng(4000, '76G7I1MO'))).status, 200);
  assert.equal(await bal(s.alice), 0);
  const sub = await submit(s.alice, id, '76g7i1mo');
  assert.equal(sub.body.autoVerify, true);
  assert.equal((await status(s.alice, id)).body.status, 'approved');
  assert.equal(await bal(s.alice), 4000);
});

test('TXID mein space / chhote letters chalte hain', async () => {
  const s = await seed();
  const id = (await startDep(s.alice, 'bkash', 'sendmoney', 500)).body.depositId;
  await submit(s.alice, id, ' dl81 k5vdzh ');
  await hook(bk(500, 'DL81K5VDZH'));
  assert.equal((await status(s.alice, id)).body.status, 'approved');
});

test('RACE: same SMS 12 baar ek saath (app retry) -> balance sirf ek baar', async () => {
  const s = await seed();
  const id = (await startDep(s.alice, 'bkash', 'sendmoney', 500)).body.depositId;
  await submit(s.alice, id, 'RACE000001');
  const results = await Promise.all(Array.from({ length: 12 }, () => hook(bk(500, 'RACE000001'))));
  results.forEach((r) => assert.equal(r.status, 200));
  assert.equal(await bal(s.alice), 500);
  assert.equal(await ctx.m.SmsLog.countDocuments({ txid: 'RACE000001' }), 1);
});

test('RACE: submit aur SMS ek saath -> balance ek hi baar', async () => {
  const s = await seed();
  const id = (await startDep(s.alice, 'bkash', 'sendmoney', 500)).body.depositId;
  await Promise.all([submit(s.alice, id, 'RACE000002'), hook(bk(500, 'RACE000002'))]);
  // dono ka kaam ho chuka, ab ek baar aur SMS bhejo (retry) - kuch badalna nahi chahiye
  await hook(bk(500, 'RACE000002'));
  assert.equal(await bal(s.alice), 500);
  assert.equal((await status(s.alice, id)).body.status, 'approved');
});

test('RACE: admin approve aur auto-approve ek saath -> balance ek hi baar', async () => {
  const s = await seed();
  const id = (await startDep(s.alice, 'bkash', 'sendmoney', 500)).body.depositId;
  await submit(s.alice, id, 'RACE000003');
  await ctx.m.MobileDeposit.updateOne({ _id: id }, { $set: { status: 'pending' } }); // review queue mein
  await Promise.all([
    ctx.call('POST', `/api/mobile-deposit/admin/deposits/${id}/approve`),
    hook(bk(500, 'RACE000003')),
  ]);
  assert.equal(await bal(s.alice), 500);
});

test('amount alag (SMS 400, deposit 500) -> admin review, balance nahi badla', async () => {
  const s = await seed();
  const id = (await startDep(s.alice, 'bkash', 'sendmoney', 500)).body.depositId;
  await submit(s.alice, id, 'AMT0000001');
  await hook(bk(400, 'AMT0000001'));
  assert.equal((await status(s.alice, id)).body.status, 'review');
  assert.equal(await bal(s.alice), 0);
  const dep = await ctx.m.MobileDeposit.findById(id);
  assert.match(dep.adminNote, /amount alag/);
});

test('bada amount (limit se upar) -> SMS match hua par admin approve karega; admin approve ek hi baar', async () => {
  const s = await seed();
  const id = (await startDep(s.alice, 'bkash', 'sendmoney', 6000)).body.depositId;
  await submit(s.alice, id, 'BIG0000001');
  await hook(bk(6000, 'BIG0000001'));
  assert.equal((await status(s.alice, id)).body.status, 'review');
  assert.equal(await bal(s.alice), 0);
  const a1 = await ctx.call('POST', `/api/mobile-deposit/admin/deposits/${id}/approve`);
  const a2 = await ctx.call('POST', `/api/mobile-deposit/admin/deposits/${id}/approve`);
  assert.equal(a1.status, 200); assert.equal(a2.status, 400);
  assert.equal(await bal(s.alice), 6000);
});

test('Rocket manual: autoVerify false, status review, SMS se kabhi approve nahi', async () => {
  const s = await seed();
  const id = (await startDep(s.alice, 'rocket', 'sendmoney', 500)).body.depositId;
  const sub = await submit(s.alice, id, 'ROCKET0001');
  assert.equal(sub.body.autoVerify, false);
  assert.equal((await status(s.alice, id)).body.status, 'review');
  const dep = await ctx.m.MobileDeposit.findById(id);
  assert.equal(dep.status, 'pending'); assert.equal(dep.autoVerify, false);
  // admin approve pehle jaisa
  const a = await ctx.call('POST', `/api/mobile-deposit/admin/deposits/${id}/approve`);
  assert.equal(a.status, 200); assert.equal(await bal(s.alice), 500);
});

test('bKash ka phone se na juda number (cashout) -> manual, SMS aaye tab bhi auto nahi', async () => {
  const s = await seed();
  const id = (await startDep(s.alice, 'bkash', 'cashout', 500)).body.depositId;
  const sub = await submit(s.alice, id, 'MANUAL0001');
  assert.equal(sub.body.autoVerify, false);
  await hook(bk(500, 'MANUAL0001'));
  assert.equal((await status(s.alice, id)).body.status, 'review');
  assert.equal(await bal(s.alice), 0);
});

test('galat signature / anjaan device -> 401; kuch DB mein nahi', async () => {
  await seed();
  assert.equal((await hook(bk(500, 'SIG0000001'), { badSig: true })).status, 401);
  const r = await ctx.sms('wrong-secret', { deviceId: 'phone1', ...bk(500, 'SIG0000002') });
  assert.equal(r.status, 401);
  const r2 = await ctx.sms(SECRET, { deviceId: 'ghost', ...bk(500, 'SIG0000003') });
  assert.equal(r2.status, 401);
  assert.equal(await ctx.m.SmsLog.countDocuments({}), 0);
});

test('OTP, Cash In, anjaan sender -> 200 ignored (retry nahi), SmsLog khali', async () => {
  await seed();
  for (const p of [
    { from: 'bKash', text: 'Your OTP is 1234' },
    { from: 'bKash', text: 'Cash In Tk 500.00 from 01355861302 successful. Fee Tk 0.00. Balance Tk 708.25. TrxID DL81K5VDZH at 08/12/2026 18:39.' },
    { from: '+8801700000000', text: bk(500, 'FAKE000001').text },
  ]) {
    const r = await hook(p);
    assert.equal(r.status, 200); assert.equal(r.body.ignored, true);
  }
  assert.equal(await ctx.m.SmsLog.countDocuments({}), 0);
});

test('verifying 2 min se purana -> job review mein bhejta hai; baad mein SMS aaye to auto-approve', async () => {
  const { runMobileDepositJobsOnce } = require('../jobs/mobileDepositJobs');
  const s = await seed();
  const id = (await startDep(s.alice, 'bkash', 'sendmoney', 500)).body.depositId;
  await submit(s.alice, id, 'LATE000001');
  await ctx.m.MobileDeposit.updateOne({ _id: id }, { $set: { submittedAt: minAgo(3) } });
  const out = await runMobileDepositJobsOnce();
  assert.equal(out.movedToReview, 1);
  assert.equal((await status(s.alice, id)).body.status, 'review');
  await hook(bk(500, 'LATE000001'));
  assert.equal((await status(s.alice, id)).body.status, 'approved');
  assert.equal(await bal(s.alice), 500);
});

test('initiated + time khatam -> job expired karta hai; submit par bhi "samay shesh"', async () => {
  const { runMobileDepositJobsOnce } = require('../jobs/mobileDepositJobs');
  const s = await seed();
  const id = (await startDep(s.alice, 'bkash', 'sendmoney', 500)).body.depositId;
  await ctx.m.MobileDeposit.updateOne({ _id: id }, { $set: { expiresAt: minAgo(1) } });
  const sub = await submit(s.alice, id, 'EXP0000001');
  assert.equal(sub.status, 400);
  await runMobileDepositJobsOnce();
  assert.equal((await status(s.alice, id)).body.status, 'expired');
});

test('phone ne SMS time par receive kiya, server ko der se mila (net band tha) -> approve', async () => {
  const s = await seed();
  const id = (await startDep(s.alice, 'bkash', 'sendmoney', 500)).body.depositId;
  await submit(s.alice, id, 'OFFL000001');
  // deposit 20 min pehle shuru hua tha (15 min ka window kal chuka), SMS 10 min pehle receive hua
  await setRaw(id, { createdAt: minAgo(20), expiresAt: minAgo(5) });
  await hook({ ...bk(500, 'OFFL000001'), receivedStamp: Date.now() - 10 * 60000 });
  assert.equal((await status(s.alice, id)).body.status, 'approved');
});

test('SMS deposit ke window ke BAAD receive hua -> review (auto approve nahi)', async () => {
  const s = await seed();
  const id = (await startDep(s.alice, 'bkash', 'sendmoney', 500)).body.depositId;
  await submit(s.alice, id, 'OFFL000002');
  await setRaw(id, { createdAt: minAgo(30), expiresAt: minAgo(15) });
  await hook(bk(500, 'OFFL000002'));
  assert.equal((await status(s.alice, id)).body.status, 'review');
  assert.equal(await bal(s.alice), 0);
});

test('Dusra user wahi TXID submit kare -> 409, pehle wale ka kuch nahi bigadta', async () => {
  const s = await seed();
  const a = (await startDep(s.alice, 'bkash', 'sendmoney', 500)).body.depositId;
  await submit(s.alice, a, 'DUP0000001');
  const b = (await startDep(s.bob, 'bkash', 'sendmoney', 500)).body.depositId;
  const r = await submit(s.bob, b, 'DUP0000001');
  assert.equal(r.status, 409);
  await hook(bk(500, 'DUP0000001'));
  assert.equal(await bal(s.alice), 500); assert.equal(await bal(s.bob), 0);
});

test('status sirf owner dekh sakta hai; history mein naye status sahi naam se', async () => {
  const s = await seed();
  const id = (await startDep(s.alice, 'bkash', 'sendmoney', 500)).body.depositId;
  await submit(s.alice, id, 'HIST000001');
  assert.equal((await status(s.bob, id)).status, 404);
  let h = await ctx.call('GET', '/api/mobile-deposit/my', { user: s.alice._id });
  assert.equal(h.body.deposits[0].status, 'verifying');
  await hook(bk(500, 'HIST000001'));
  h = await ctx.call('GET', '/api/mobile-deposit/my', { user: s.alice._id });
  assert.equal(h.body.deposits[0].status, 'approved');
  const r = await startDep(s.alice, 'rocket', 'sendmoney', 300);
  await submit(s.alice, r.body.depositId, 'HIST000002');
  h = await ctx.call('GET', '/api/mobile-deposit/my', { user: s.alice._id });
  assert.ok(h.body.deposits.some((d) => d.status === 'review'));
});

test('balance add fail (user delete) -> deposit wapas verifying, SMS free, kuch credit nahi', async () => {
  const s = await seed();
  const id = (await startDep(s.alice, 'bkash', 'sendmoney', 500)).body.depositId;
  await submit(s.alice, id, 'FAIL000001');
  await ctx.m.User.deleteOne({ _id: s.alice._id });
  const w = await hook(bk(500, 'FAIL000001'));
  assert.equal(w.status, 200);
  const dep = await ctx.m.MobileDeposit.findById(id);
  assert.equal(dep.status, 'verifying'); assert.equal(dep.approvedBy, '');
  assert.equal((await ctx.m.SmsLog.findOne({ txid: 'FAIL000001' })).usedBy, null);
});

test('heartbeat: sahi token se phone online; galat token 401', async () => {
  const s = await seed({ online: false });
  assert.equal((await ctx.call('POST', '/api/gateway/heartbeat?device=phone1&token=nope')).status, 401);
  assert.equal((await ctx.call('POST', '/api/gateway/heartbeat?device=ghost&token=' + HB)).status, 401);
  const ok = await ctx.call('POST', `/api/gateway/heartbeat?device=phone1&token=${HB}`);
  assert.equal(ok.status, 200);
  const r = await ctx.call('GET', '/api/mobile-deposit/available', { user: s.alice._id });
  assert.ok(r.body.available.bkash.includes('sendmoney'));
});

test('admin amount edit kiya ho to auto-approve nahi (admin ka faisla)', async () => {
  const s = await seed();
  const id = (await startDep(s.alice, 'bkash', 'sendmoney', 500)).body.depositId;
  await submit(s.alice, id, 'ADM0000001');
  await ctx.m.MobileDeposit.updateOne({ _id: id }, { $set: { status: 'pending', adminAmount: 450 } });
  await hook(bk(500, 'ADM0000001'));
  assert.equal(await bal(s.alice), 0);
  const a = await ctx.call('POST', `/api/mobile-deposit/admin/deposits/${id}/approve`);
  assert.equal(a.status, 200); assert.equal(await bal(s.alice), 450);
});

test('adminGuard: ADMIN_API_KEY set ho to admin routes bina key ke 401, key ke saath 200; set na ho to khule (purana behaviour)', async () => {
  await seed();
  assert.equal((await ctx.call('GET', '/api/mobile-deposit/admin/numbers')).status, 200);
  process.env.ADMIN_API_KEY = 'k-123';
  try {
    assert.equal((await ctx.call('GET', '/api/mobile-deposit/admin/numbers')).status, 401);
    assert.equal((await ctx.call('GET', '/api/mobile-deposit/admin/numbers', { headers: { 'x-admin-key': 'bad' } })).status, 401);
    const ok = await ctx.call('GET', '/api/mobile-deposit/admin/numbers', { headers: { 'x-admin-key': 'k-123' } });
    assert.equal(ok.status, 200);
    const nb = ok.body.numbers.find((n) => n.number === '01711000000');
    assert.equal(nb.deviceId, 'phone1'); assert.equal(nb.deviceOnline, true);
    // user routes par asar nahi
    const u = await ctx.call('GET', '/api/mobile-deposit/available', { user: 'x' });
    assert.equal(u.status, 200);
  } finally { delete process.env.ADMIN_API_KEY; }
});

test('TEST MODE end-to-end: doosre number ka bKash jaisa SMS (phone ke app se) -> balance add; mode band hote hi ignore', async () => {
  const s = await seed();
  process.env.GATEWAY_TEST_SENDERS = '01712345678:bkash';
  try {
    const id = (await startDep(s.alice, 'bkash', 'sendmoney', 100)).body.depositId;
    await submit(s.alice, id, 'TEST000001');
    const w = await hook({ from: '+8801712345678', text: bk(100, 'TEST000001').text });
    assert.equal(w.status, 200);
    assert.equal((await status(s.alice, id)).body.status, 'approved');
    assert.equal(await bal(s.alice), 100);
    // mode band -> wahi number ka SMS ignore
    delete process.env.GATEWAY_TEST_SENDERS;
    const id2 = (await startDep(s.bob, 'bkash', 'sendmoney', 100)).body.depositId;
    await submit(s.bob, id2, 'TEST000002');
    const w2 = await hook({ from: '+8801712345678', text: bk(100, 'TEST000002').text });
    assert.equal(w2.body.ignored, true);
    assert.equal((await status(s.bob, id2)).body.status, 'verifying');
    assert.equal(await bal(s.bob), 0);
  } finally { delete process.env.GATEWAY_TEST_SENDERS; }
});
