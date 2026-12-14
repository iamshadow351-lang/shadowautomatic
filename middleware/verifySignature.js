'use strict';
const crypto = require('crypto');

// App ka contract (RequestHmacSignatureTest.java): HMAC-SHA256, body ke UTF-8 bytes par,
// lowercase hex, header "X-Signature".
function computeSignature(secret, rawBody) {
  return crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
}

function verifySignature(secret, rawBody, signatureHeader) {
  if (!secret || !rawBody || typeof signatureHeader !== 'string') return false;
  const given = signatureHeader.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(given)) return false;
  const expected = computeSignature(secret, rawBody);
  return crypto.timingSafeEqual(Buffer.from(given, 'hex'), Buffer.from(expected, 'hex'));
}

// express.json({ verify: rawBodySaver }) lagao taaki req.rawBody mile (signature RAW body par banta hai)
function rawBodySaver(req, _res, buf) {
  req.rawBody = buf;
}

// getSecret(deviceId) -> secret string ya null. deviceId body se aata hai (untrusted), lekin
// signature sahi tabhi banega jab us device ka secret pata ho.
function deviceAuth(getSecret) {
  return async function (req, res, next) {
    try {
      const deviceId = req.body && req.body.deviceId;
      if (typeof deviceId !== 'string' || !deviceId) return res.status(401).json({ success: false });
      const secret = await getSecret(deviceId);
      if (!verifySignature(secret, req.rawBody, req.get('X-Signature'))) {
        return res.status(401).json({ success: false });
      }
      req.deviceId = deviceId;
      return next();
    } catch (e) {
      return res.status(500).json({ success: false });
    }
  };
}
module.exports = { computeSignature, verifySignature, rawBodySaver, deviceAuth };
