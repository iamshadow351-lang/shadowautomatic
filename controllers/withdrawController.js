const WithdrawRequest = require("../models/WithdrawRequest");
const User = require("../models/User");
const bcrypt = require("bcryptjs");
const Order = require("../models/Order");

const WITHDRAW_METHODS = ["bkash", "nagad", "rocket", "upay"];

// 🔒 Admin ne withdraw lock kiya ho to ye message user ko dikhega
const WITHDRAW_LOCKED_MESSAGE =
  "Withdraw disabled, please contact customer service to know more.";

/**
 * USER → Withdraw lock status
 * Home page popup kholne se pehle isse check karta hai
 */
exports.getWithdrawStatus = async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select("withdrawLocked");

    if (!user) {
      return res
        .status(404)
        .json({ success: false, message: "User not found" });
    }

    return res.json({
      success: true,
      locked: !!user.withdrawLocked,
      message: user.withdrawLocked ? WITHDRAW_LOCKED_MESSAGE : ""
    });
  } catch (error) {
    console.error("getWithdrawStatus error:", error);

    return res
      .status(500)
      .json({ success: false, message: "Server error" });
  }
};

/**
 * USER → Create withdraw request
 * Frontend sends:
 * - amount
 * - invitationCode
 * - method (bkash / nagad / rocket / upay)
 * - withdrawPassword (us platform ka user ka apna set kiya hua withdraw password)
 *
 * Wallet Name + Number backend khud user ke us platform ke saved wallet se leta hai.
 */
exports.requestWithdraw = async (req, res) => {
  try {
    const {
      amount,
      invitationCode,
      withdrawPassword
    } = req.body;
    const method = String(req.body.method || "").trim().toLowerCase();

    const userId = req.user.id;

    // ✅ Basic validation
    if (!amount || isNaN(amount) || Number(amount) <= 0) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid amount" });
    }

    if (!withdrawPassword) {
      return res
        .status(400)
        .json({ success: false, message: "Password required" });
    }

    if (!WITHDRAW_METHODS.includes(method)) {
      return res
        .status(400)
        .json({ success: false, message: "Please choose a withdrawal method" });
    }

    // ✅ Get user
    const user = await User.findById(userId).select(
      "+withdrawPasswordHash +withdrawalWallets.passwordHash"
    );

    if (!user) {
      return res
        .status(404)
        .json({ success: false, message: "User not found" });
    }

    // 🔒 Admin ne is user ka withdraw lock kiya hua hai
    if (user.withdrawLocked) {
      return res.status(403).json({
        success: false,
        locked: true,
        message: WITHDRAW_LOCKED_MESSAGE
      });
    }

    // 📱 Withdrawal details (Name + Number + Withdraw password) set hone chahiye
    const wallets = user.getWithdrawWallets();

    if (wallets.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Please set your withdrawal details first"
      });
    }

    // 📱 Chuna hua platform user ne link kiya hona chahiye
    const wallet = wallets.find((w) => w.method === method);

    if (!wallet || !wallet.passwordHash) {
      return res.status(400).json({
        success: false,
        message: "This wallet is not linked. Please link it first"
      });
    }

    // 🔐 Verify WITHDRAW password (us platform ka)
    const isMatch = await bcrypt.compare(
      withdrawPassword,
      wallet.passwordHash
    );

    if (!isMatch) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid password" });
    }

    // 📦 Check if user has any orders

    // ❌ Agar current active order hai
    // Active order grabbed but not submitted
    if ((user.currentOrders || 0) > 0) {
      return res.status(400).json({
        success: false,
        message: "Complete your current order first"
      });
    }

    // Once user submits even 1 order,
    // then 15 order withdrawal rule starts
    if (
      (user.totalOrders || 0) > 0 &&
      (user.totalOrders || 0) < 15
    ) {
      return res.status(400).json({
        success: false,
        message: `Complete ${
          15 - (user.totalOrders || 0)
        } more orders to unlock withdrawals`
      });
    }

    // 💰 Balance check
    if (user.totalBalance < Number(amount)) {
      return res
        .status(400)
        .json({ success: false, message: "Insufficient balance" });
    }

    // 📝 Create withdraw request (NO PASSWORD STORED)
    const withdrawRequest = await WithdrawRequest.create({
      user: userId,
      amount: Number(amount),
      method: wallet.method,
      walletName: wallet.name,
      walletNumber: wallet.number,
      invitationCode,
      status: "pending",
    });

    return res.status(201).json({
      success: true,
      message: "Withdrawal request submitted successfully",
      withdraw: withdrawRequest,
    });

  } catch (error) {
    console.error("requestWithdraw error:", error);

    return res
      .status(500)
      .json({ success: false, message: "Server error" });
  }
};

/**
 * ADMIN → Approve withdraw
 * - Deduct balance
 * - Keep approved request in database
 * - Save status as approved
 */
exports.approveWithdraw = async (req, res) => {
  try {
    const withdrawRequest = await WithdrawRequest
      .findById(req.params.id)
      .populate("user");

    if (!withdrawRequest) {
      return res.status(404).json({
        success: false,
        message: "Withdraw request not found"
      });
    }

    // 🛡️ Prevent duplicate approval
    if (withdrawRequest.status !== "pending") {
      return res.status(400).json({
        success: false,
        message: "This withdrawal request has already been processed"
      });
    }

    const user = withdrawRequest.user;

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found"
      });
    }

    // Safety check
    if (user.totalBalance < withdrawRequest.amount) {
      return res
        .status(400)
        .json({
          success: false,
          message: "Insufficient balance at approval time"
        });
    }

    // 💸 Deduct balance
    user.totalBalance -= withdrawRequest.amount;
    await user.save();

    // ✅ Keep approved withdrawal record
    withdrawRequest.status = "approved";
    await withdrawRequest.save();

    return res.json({
      success: true,
      message: "Withdraw approved and balance updated",
      withdraw: withdrawRequest
    });

  } catch (error) {
    console.error("approveWithdraw error:", error);

    return res
      .status(500)
      .json({ message: "Server error" });
  }
};

/**
 * ADMIN → Reject withdraw
 * - Just delete request
 */
exports.rejectWithdraw = async (req, res) => {
  try {
    const withdrawRequest = await WithdrawRequest.findById(req.params.id);

    if (!withdrawRequest) {
      return res.status(404).json({
        message: "Withdraw request not found"
      });
    }

    await WithdrawRequest.findByIdAndDelete(req.params.id);

    return res.json({
      success: true,
      message: "Withdraw request rejected and removed",
    });

  } catch (error) {
    console.error("rejectWithdraw error:", error);

    return res
      .status(500)
      .json({ message: "Server error" });
  }
};