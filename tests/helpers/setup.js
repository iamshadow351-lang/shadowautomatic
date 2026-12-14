'use strict';
// Integration test harness: asli MongoDB (MONGO_TEST_URL) + asli routes/controllers/models.
// authMiddleware hamesha stub (header x-test-user). PaymentNumber stub tabhi jab asli file project mein na ho.
const path = require('path');
const fs = require('fs');
const http = require('http');
const Module = require('module');
const crypto = require('crypto');

const root = path.resolve(__dirname, '..', '..');
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (request, parent, ...rest) {
  if (/middleware\/authMiddleware$/.test(request)) return path.join(root, 'tests/stubs/authMiddleware.js');
  if (/models\/PaymentNumber$/.test(request) && !fs.existsSync(path.join(root, 'models/PaymentNumber.js'))) {
    return path.join(root, 'tests/stubs/PaymentNumber.js');
  }
  return origResolve.call(this, request, parent, ...rest);
};

const express = require('express');
const mongoose = require('mongoose');
const { computeSignature } = require('../../middleware/verifySignature');

async function boot() {
  const url = process.env.MONGO_TEST_URL;
  if (!url) throw new Error('MONGO_TEST_URL set karo (jaise mongodb://127.0.0.1:27018)');
  await mongoose.connect(url, { dbName: 'gateway_test_' + crypto.randomBytes(4).toString('hex') });

  const m = {
    User: require('../../models/User'),
    MobileDeposit: require('../../models/MobileDeposit'),
    SmsLog: require('../../models/SmsLog'),
    GatewayDevice: require('../../models/GatewayDevice'),
    PaymentNumber: require('../../models/PaymentNumber'),
  };
  await Promise.all(Object.values(m).map((M) => M.init()));

  const app = express();
  app.use(express.json({
    verify: (req, res, buf) => { if (req.originalUrl.startsWith('/api/gateway')) req.rawBody = buf; },
  }));
  app.use('/api/mobile-deposit', require('../../routes/mobileDepositRoutes'));
  app.use('/api/gateway', require('../../routes/gatewayRoutes'));
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;

  const call = async (method, p, { user, body, headers = {}, raw } = {}) => {
    const h = { ...headers };
    if (user) h['x-test-user'] = String(user);
    let payload;
    if (raw !== undefined) { payload = raw; h['content-type'] = 'application/json'; }
    else if (body !== undefined) { payload = JSON.stringify(body); h['content-type'] = 'application/json'; }
    const res = await fetch(base + p, { method, headers: h, body: payload });
    let json = null; try { json = await res.json(); } catch (_) {}
    return { status: res.status, body: json };
  };

  // Signed SMS webhook (bilkul app jaisa: HMAC-SHA256 hex, header X-Signature)
  const sms = (secret, payload, opts = {}) => {
    const raw = JSON.stringify(payload);
    const sig = opts.badSig ? '0'.repeat(64) : computeSignature(secret, raw);
    return call('POST', '/api/gateway/sms-webhook', { raw, headers: { 'X-Signature': sig } });
  };

  const close = async () => { await new Promise((r) => server.close(r)); await mongoose.connection.dropDatabase(); await mongoose.disconnect(); };
  return { m, call, sms, close, mongoose };
}
module.exports = { boot, root };
