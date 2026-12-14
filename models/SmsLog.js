// /backend/models/SmsLog.js
// Android gateway app se aaye bKash / Nagad "payment received" SMS (sirf parsed data).
// Poora SMS text aur balance yahan SAVE NAHI hota (privacy).
const mongoose = require("mongoose");
const { Schema } = mongoose;

const SmsLogSchema = new Schema(
  {
    method: { type: String, enum: ["bkash", "nagad"], required: true },
    // Transaction ID (uppercase, bina space)
    txid: { type: String, required: true, uppercase: true, trim: true },
    amount: { type: Number, required: true },
    // Kaun sa phone (GatewayDevice.deviceId) ne SMS receive kiya
    deviceId: { type: String, required: true },
    // Phone ne SMS kab receive kiya (matching isi time se hoti hai)
    receivedAt: { type: Date, required: true },
    // SMS ke andar likha time (jaisa SMS mein tha), sirf record ke liye
    smsTime: { type: String, default: "" },
    kind: { type: String, default: "" },
    // Bhejne wale ka number masked (017*****78)
    otherParty: { type: String, default: "" },
    // Kis deposit ne is SMS ko use kiya (ek SMS ek hi baar)
    usedBy: { type: Schema.Types.ObjectId, ref: "MobileDeposit", default: null }
  },
  { timestamps: true }
);

// Ek method par ek TXID ka ek hi SMS record
SmsLogSchema.index({ method: 1, txid: 1 }, { unique: true, name: "sms_method_txid_unique" });
// 90 din baad apne aap delete (privacy + storage)
SmsLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60, name: "sms_ttl_90d" });

module.exports = mongoose.model("SmsLog", SmsLogSchema);
