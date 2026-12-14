// /backend/middleware/gatewayAuth.js
// Android gateway app ke requests: HMAC-SHA256 signature (header X-Signature) check.
// JWT/user login nahi, sirf phone ka secret. Galat signature = 401.
const GatewayDevice = require("../models/GatewayDevice");
const { deviceAuth } = require("./verifySignature");

module.exports = deviceAuth(async (deviceId) => {
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(deviceId)) return null;
  const device = await GatewayDevice.findOne({ deviceId, isActive: true }).select("+secret").lean();
  return device ? device.secret : null;
});
