// /backend/middleware/adminGuard.js
// ABHI BAND (opt-in). .env mein ADMIN_API_KEY set karoge tabhi chalu hoga.
//
// DHYAN: sirf ye guard asli suraksha nahi hai agar key frontend ke JS bundle mein likhi ho
// (koi bhi padh lega). Sahi tareeka: admin ka asli login (JWT) + isAdmin check.
// Wo admin panel ke frontend files dekh kar lagana hai. Tab tak ye ek temporary roka hai.
const crypto = require("crypto");

let warned = false;

module.exports = function adminGuard(req, res, next) {
  const key = process.env.ADMIN_API_KEY;
  if (!key) {
    if (!warned) {
      warned = true;
      console.warn("⚠️  ADMIN_API_KEY set nahi hai: /api/mobile-deposit/admin/* bina login ke khula hai!");
    }
    return next();
  }
  const given = String(req.get("x-admin-key") || "");
  const a = crypto.createHash("sha256").update(given).digest();
  const b = crypto.createHash("sha256").update(key).digest();
  if (!crypto.timingSafeEqual(a, b)) {
    return res.status(401).json({ success: false, message: "Unauthorized" });
  }
  return next();
};
