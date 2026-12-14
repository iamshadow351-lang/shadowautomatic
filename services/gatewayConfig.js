// /backend/services/gatewayConfig.js
// SMS-gateway (bKash / Nagad auto-verify) ki settings. Sab .env se badal sakte hain.
const int = (value, fallback) => {
  const n = parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

module.exports = {
  // Sirf in methods ka SMS parser bana hai. Rocket / Upay manual hi rahenge.
  AUTO_METHODS: ["bkash", "nagad"],

  // TXID submit ke baad itni der (sec) tak SMS ka intezar; phir admin review (status "pending")
  VERIFY_REVIEW_AFTER_MS: int(process.env.GATEWAY_VERIFY_REVIEW_SECONDS, 120) * 1000,

  // Phone ne itne minute se heartbeat/SMS nahi bheja = offline. Uska number users ko nahi dikhega.
  DEVICE_STALE_MS: int(process.env.GATEWAY_DEVICE_STALE_MINUTES, 20) * 60 * 1000,

  // Isse bada amount auto-approve nahi hoga, admin review mein jayega (BDT)
  AUTO_APPROVE_MAX_AMOUNT: int(process.env.GATEWAY_AUTO_APPROVE_MAX, 5000),

  // Phone aur server ki ghadi mein itna farak chalega
  CLOCK_SKEW_MS: 2 * 60 * 1000
};
