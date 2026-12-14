// TEST STUB: aapka asli models/PaymentNumber.js nahi mila tha; controller ke use se fields nikaale.
const mongoose = require("mongoose");
const S = new mongoose.Schema({
  method: { type: String, required: true },
  payType: { type: String, required: true },
  number: { type: String, required: true },
  label: { type: String, default: "" },
  isActive: { type: Boolean, default: true },
  usageCount: { type: Number, default: 0 }
}, { timestamps: true });
module.exports = mongoose.models.PaymentNumber || mongoose.model("PaymentNumber", S);
