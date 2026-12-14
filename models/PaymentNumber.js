// /backend/models/PaymentNumber.js
// Admin ke add kiye hue payment numbers (bKash / Nagad / Rocket / Upay / Bank).
// Ek (method + payType) par maximum 10 numbers (controller me enforce hota hai).
const mongoose = require("mongoose");
const { Schema } = mongoose;

const PaymentNumberSchema = new Schema(
  {
    method: {
      type: String,
      enum: ["bkash", "nagad", "rocket", "upay", "bank"],
      required: true,
      index: true
    },

    // bank ke liye sirf "sendmoney" use hota hai
    payType: {
      type: String,
      enum: ["cashout", "sendmoney", "merchant"],
      required: true
    },

    // Mobile number ya bank account number
    number: {
      type: String,
      required: true,
      trim: true,
      maxlength: 40
    },

    // Optional note (bank ka naam / account holder etc.)
    label: {
      type: String,
      default: "",
      trim: true,
      maxlength: 60
    },

    // Admin kabhi bhi band kar sakta hai (band number user ko nahi dikhega)
    isActive: {
      type: Boolean,
      default: true
    },

    // Round-robin rotation: jiska usageCount sabse kam, wahi agla user ko milta hai
    usageCount: {
      type: Number,
      default: 0
    }
  },
  { timestamps: true }
);

PaymentNumberSchema.index({ method: 1, payType: 1, isActive: 1, usageCount: 1 });

module.exports = mongoose.model("PaymentNumber", PaymentNumberSchema);