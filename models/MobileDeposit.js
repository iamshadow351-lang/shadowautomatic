// /backend/models/MobileDeposit.js
// Mobile wallet (bKash / Nagad / Rocket / Upay) deposit requests.
// bKash / Nagad: SMS-gateway se auto-verify. Rocket / Upay: admin manual review.
//
// Status flow:
//   initiated -> user ne amount dala, number mila, timer chal raha hai
//   verifying -> (auto) TXID submit hua, gateway SMS se match ho raha hai
//   pending   -> admin review ka wait (manual method, ya auto-match nahi hua / bada amount)
//   approved  -> balance add ho gaya (approvedBy: "auto" ya "admin")
//   rejected  -> admin ne reject kiya
//   expired   -> TXID submit hone se pehle timer khatam
const mongoose = require("mongoose");
const { Schema } = mongoose;

const MobileDepositSchema = new Schema(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true
    },

    method: {
      type: String,
      enum: ["bkash", "nagad", "rocket", "upay", "bank"],
      required: true
    },

    payType: {
      type: String,
      enum: ["cashout", "sendmoney", "merchant"],
      required: true
    },

    // User ne jo amount dala (BDT)
    amount: {
      type: Number,
      required: true,
      min: 1
    },

    // Admin ne amount edit kiya ho to yahan (credit isi se hota hai)
    adminAmount: {
      type: Number,
      default: null
    },

    // User ko kaunsa number dikhaya gaya (snapshot - number delete ho jaye tab bhi record rahe)
    paymentNumber: {
      type: Schema.Types.ObjectId,
      ref: "PaymentNumber",
      default: null
    },
    number: {
      type: String,
      required: true
    },

    // Transaction ID (uppercase). Jab tak submit nahi hua, field hi nahi hoga.
    txid: {
      type: String,
      trim: true,
      uppercase: true
    },

    status: {
      type: String,
      enum: ["initiated", "verifying", "pending", "approved", "rejected", "expired"],
      default: "initiated",
      index: true
    },

    expiresAt: {
      type: Date,
      required: true
    },

    // ---- SMS-gateway (auto-verify) ----
    // Is deposit ka number kisi online gateway phone se juda tha (start ke waqt)
    autoVerify: { type: Boolean, default: false },
    // Wo phone (GatewayDevice.deviceId)
    deviceId: { type: String, default: "" },
    // Jis SMS se match hua
    matchedSms: { type: Schema.Types.ObjectId, ref: "SmsLog", default: null },
    approvedBy: { type: String, enum: ["", "admin", "auto"], default: "" },
    // Balance credit hone ka time (audit)
    creditedAt: { type: Date, default: null },

    submittedAt: { type: Date, default: null },
    reviewedAt: { type: Date, default: null },
    reviewedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    adminNote: { type: String, default: "" }
  },
  { timestamps: true }
);

// Auto-verify job: "verifying" requests jo der se atki hain
MobileDepositSchema.index({ status: 1, submittedAt: 1 }, { name: "status_submitted" });

// Ek hi TXID ek method par do baar use nahi ho sakta
// (partial index: sirf jab txid string ho)
MobileDepositSchema.index(
  { method: 1, txid: 1 },
  {
    name: "method_txid_unique_when_set",
    unique: true,
    partialFilterExpression: { txid: { $type: "string" } }
  }
);

module.exports = mongoose.model("MobileDeposit", MobileDepositSchema);