const mongoose = require("mongoose");
const { Schema } = mongoose;

const WithdrawRequestSchema = new Schema(
  {
    // 🔗 User who requested withdrawal
    user: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    // 💰 Withdrawal amount
    amount: {
      type: Number,
      required: true,
    },

    // 💳 Kis platform par bhejna hai (bkash / nagad / rocket / upay)
    method: {
      type: String,
      enum: ["", "bkash", "nagad", "rocket", "upay"],
      default: "",
    },

    // 📱 Mobile wallet details (user ne wallet page me khud set kiye)
    walletName: {
      type: String,
      default: "",
    },

    walletNumber: {
      type: String,
      default: "",
    },

    // 🏦 Purane (USDT) requests ke liye - ab naye requests me required nahi
    walletAddress: {
      type: String,
      default: "",
    },

    network: {
      type: String,
      enum: ["", "BEP20", "TRC20"],
      default: "",
    },

    // 🧾 Invitation code (for admin reference)
    invitationCode: {
      type: String,
    },

    // ⏳ Request status (admin controlled)
    status: {
      type: String,
      enum: ["pending", "approved", "rejected"],
      default: "pending",
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model("WithdrawRequest", WithdrawRequestSchema);