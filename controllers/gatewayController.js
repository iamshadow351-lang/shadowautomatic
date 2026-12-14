// /backend/controllers/gatewayController.js
// Android SMS-forwarder app ke endpoints (HMAC se, user login se nahi).
//   POST /api/gateway/sms-webhook
//   GET|POST /api/gateway/heartbeat?device=phone1&token=...
const crypto = require("crypto");
const GatewayDevice = require("../models/GatewayDevice");
const SmsLog = require("../models/SmsLog");
const { parseSms } = require("../services/smsParser");
const { matchSms } = require("../services/depositMatchService");

const SEVEN_DAYS = 7 * 24 * 60 * 60 * 1000;

// App ka receivedStamp (ms). Bekaar ho to server ka abhi ka time.
const sanitizeReceivedAt = (stamp) => {
  const n = Number(stamp);
  const now = Date.now();
  if (Number.isFinite(n) && n > now - SEVEN_DAYS && n <= now + 5 * 60 * 1000) return new Date(n);
  return new Date(now);
};

const maskNumber = (n) => {
  const s = String(n || "");
  return s.length >= 6 ? `${s.slice(0, 3)}*****${s.slice(-2)}` : "";
};

const safeEqual = (a, b) => {
  const ha = crypto.createHash("sha256").update(String(a)).digest();
  const hb = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
};

/* POST /api/gateway/sms-webhook
   body: { deviceId, from, text, receivedStamp, sim, battery }
   Signature sahi hone ke baad yahan aata hai (middleware/gatewayAuth).
   Hamesha 200 (parse na ho tab bhi), warna app 10 baar retry karega. Sirf DB error par 500 (retry chahiye). */
exports.smsWebhook = async (req, res) => {
  try {
    const { from, text, receivedStamp } = req.body || {};
    const deviceId = req.deviceId;

    const alive = { lastSeen: new Date() };

    const parsed = parseSms(from, text);
    if (!parsed || !parsed.depositable) {
      await GatewayDevice.updateOne({ deviceId }, { $set: alive });
      return res.json({ success: true, ignored: true });
    }

    alive.lastSmsAt = new Date();
    await GatewayDevice.updateOne({ deviceId }, { $set: alive });

    let sms;
    try {
      sms = await SmsLog.create({
        method: parsed.method,
        txid: parsed.txid,
        amount: parsed.amount,
        deviceId,
        receivedAt: sanitizeReceivedAt(receivedStamp),
        smsTime: parsed.smsTime || "",
        kind: parsed.kind,
        otherParty: maskNumber(parsed.otherParty)
      });
    } catch (err) {
      if (err && err.code === 11000) {
        // App ka retry (ya dobara bheja gaya). Pehle wala record hi sahi.
        sms = await SmsLog.findOne({ method: parsed.method, txid: parsed.txid });
      } else {
        throw err;
      }
    }

    // Wahi TXID kisi aur phone se aaya? Pehle wale ko hi maanenge, doosra ignore.
    if (!sms || sms.deviceId !== deviceId) {
      return res.json({ success: true, ignored: true });
    }

    await matchSms(sms);
    return res.json({ success: true });
  } catch (err) {
    console.error("gateway smsWebhook error:", err);
    return res.status(500).json({ success: false });
  }
};

/* GET|POST /api/gateway/heartbeat?device=phone1&token=...
   App ka heartbeat. Isse pata chalta hai phone online hai ya nahi. */
exports.heartbeat = async (req, res) => {
  try {
    const deviceId = String(req.query.device || "");
    const token = String(req.query.token || "");
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(deviceId) || !token) {
      return res.status(401).json({ success: false });
    }
    const device = await GatewayDevice.findOne({ deviceId, isActive: true }).select("+heartbeatToken");
    if (!device || !safeEqual(device.heartbeatToken, token)) {
      return res.status(401).json({ success: false });
    }
    await GatewayDevice.updateOne({ _id: device._id }, { $set: { lastSeen: new Date() } });
    return res.json({ success: true });
  } catch (err) {
    console.error("gateway heartbeat error:", err);
    return res.status(500).json({ success: false });
  }
};
