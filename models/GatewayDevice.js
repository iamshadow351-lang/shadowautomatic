// /backend/models/GatewayDevice.js
// Ek Android phone (forwarder app) jo SMS padhkar server ko bhejta hai.
// Banana / number jodna: `node scripts/gatewayCli.js` (neeche README dekho).
const mongoose = require("mongoose");
const { Schema } = mongoose;

const GatewayDeviceSchema = new Schema(
  {
    // App ke payload ka "deviceId" (jaise phone1)
    deviceId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      match: /^[A-Za-z0-9_-]{1,40}$/
    },
    name: { type: String, default: "", trim: true, maxlength: 60 },

    // HMAC secret (app ke rule mein wahi). Query mein by default nahi aata.
    secret: { type: String, required: true, select: false },
    // Heartbeat URL ka token (?device=phone1&token=...)
    heartbeatToken: { type: String, required: true, select: false },

    isActive: { type: Boolean, default: true },

    lastSeen: { type: Date, default: null },
    lastSmsAt: { type: Date, default: null },

    // Is phone ke SIM par jo PaymentNumber hain (sirf bkash / nagad). Inhi par auto-verify chalega.
    paymentNumbers: [{ type: Schema.Types.ObjectId, ref: "PaymentNumber" }]
  },
  { timestamps: true }
);

module.exports = mongoose.model("GatewayDevice", GatewayDeviceSchema);
