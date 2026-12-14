const User = require("../models/User");
const DepositRequest = require("../models/DepositRequest");
const WithdrawRequest = require("../models/WithdrawRequest");
const Kyc = require("../models/Kyc");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");

/* ======================================================
   ✅ EXISTING FUNCTION (UNCHANGED – AS YOU SAID)
====================================================== */
exports.setDepositWallet = async (req, res) => {
    try {
      const { username, address } = req.body;
  
      if (!username || !address) {
        return res.status(400).json({
          success: false,
          message: "Username and address required"
        });
      }
  
      // 🔥 FIX HERE
      const user = await User.findOne({
        $or: [
          { nickname: username },
          { phone: username }
        ]
      });
  
      if (!user) {
        return res.status(404).json({
          success: false,
          message: "User not found"
        });
      }
  
      user.depositWallet.address = address;
      user.depositWallet.network = "TRC20";
  
      // optional sync
      
  
      await user.save();
  
      res.json({
        success: true,
        message: "Deposit address updated"
      });
    } catch (err) {
      console.error("setDepositWallet error:", err);
      res.status(500).json({
        success: false,
        message: "Server error"
      });
    }
  };
  

/* ======================================================
   📊 DASHBOARD STATS
====================================================== */
exports.getStats = async (req, res) => {
  try {
    const totalUsers = await User.countDocuments();

    const totalBalanceAgg = await User.aggregate([
      { $group: { _id: null, total: { $sum: "$totalBalance" } } }
    ]);

    const totalDepositsAgg = await DepositRequest.aggregate([
      { $match: { status: "approved" } },
      { $group: { _id: null, total: { $sum: "$amount" } } }
    ]);

    const totalWithdrawAgg = await WithdrawRequest.aggregate([
      { $match: { status: "approved" } },
      { $group: { _id: null, total: { $sum: "$amount" } } }
    ]);

    res.json({
      success: true,
      stats: {
        totalUsers,
        totalBalance: totalBalanceAgg[0]?.total || 0,
        totalDeposits: totalDepositsAgg[0]?.total || 0,
        totalWithdrawals: totalWithdrawAgg[0]?.total || 0,
        pendingDeposits: await DepositRequest.countDocuments({ status: "pending" }),
        pendingWithdrawals: await WithdrawRequest.countDocuments({ status: "pending" })
      }
    });
  } catch (err) {
    res.status(500).json({ success: false });
  }
};

/* ======================================================
   💰 DEPOSIT REQUESTS
====================================================== */
exports.getDepositRequests = async (req, res) => {
  const requests = await DepositRequest
    .find({ status: "pending" })
    .populate("user", "nickname phone");

  res.json({ success: true, requests });
};

exports.approveDeposit = async (req, res) => {
  const deposit = await DepositRequest.findById(req.params.id);
  if (!deposit) return res.status(404).json({ success: false });

  deposit.status = "approved";
  await deposit.save();

  await User.findByIdAndUpdate(deposit.user, {
    $inc: { totalBalance: deposit.amount }
  });
  

  res.json({ success: true });
};

exports.rejectDeposit = async (req, res) => {
  await DepositRequest.findByIdAndUpdate(req.params.id, {
    status: "rejected"
  });
  res.json({ success: true });
};

/* ======================================================
   💸 WITHDRAW REQUESTS
====================================================== */
exports.getWithdrawRequests = async (req, res) => {
  const requests = await WithdrawRequest
    .find({ status: "pending" })
    .populate("user", "nickname phone");

  res.json({ success: true, requests });
};

exports.approveWithdraw = async (req, res) => {
  const withdraw = await WithdrawRequest.findById(req.params.id);
  if (!withdraw) return res.status(404).json({ success: false });

  withdraw.status = "approved";
  await withdraw.save();

  await User.findByIdAndUpdate(withdraw.user, {
    $inc: { totalBalance: -withdraw.amount }
  });
  

  res.json({ success: true });
};

exports.rejectWithdraw = async (req, res) => {
  await WithdrawRequest.findByIdAndUpdate(req.params.id, {
    status: "rejected"
  });
  res.json({ success: true });
};

/* ======================================================
   🧮 UPDATE USER BALANCE (ADMIN)
====================================================== */
exports.updateBalance = async (req, res) => {
    const { username, amount } = req.body;
  
    if (!username || amount === undefined) {
      return res.status(400).json({
        success: false,
        message: "Username and amount required"
      });
    }
  
    // IMPORTANT FIX 👇
    const user = await User.findOne({
      $or: [
        { nickname: username },
        { phone: username }
      ]
    });
  
    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found"
      });
    }
  
    user.totalBalance += Number(amount);
    await user.save();
  
    res.json({
      success: true,
      message: "Balance updated successfully"
    });
  };
  

/* ======================================================
   🔍 SEARCH USERS
====================================================== */
exports.searchUsers = async (req, res) => {
  const query = req.query.query;

  const users = await User.find({
    $or: [
      { username: new RegExp(query, "i") },
      { nickname: new RegExp(query, "i") }
    ]
  });

  res.json({ success: true, users });
};

/* ======================================================
   ♻ RESET USER
====================================================== */
exports.resetUser = async (req, res) => {
  await User.findByIdAndUpdate(req.params.userId, {
    totalBalance: 0,
    todayProfit: 0,
    totalOrders: 0,
    orderProfit: 0 // অর্ডার আয় bhi reset hoga
  });

  res.json({ success: true });
};

/* ======================================================
   🏦 UPDATE DEPOSIT ADDRESS (ADMIN PANEL)
====================================================== */
exports.updateDepositAddress = async (req, res) => {
  const { username, depositAddress } = req.body;

  const user = await User.findOne({ username });
  if (!user) {
    return res.status(404).json({ success: false });
  }

  user.wallet = { address: depositAddress };
  await user.save();

  res.json({ success: true });
};
/* ======================================================
   📜 DEPOSIT HISTORY (APPROVED + REJECTED)
====================================================== */
exports.getDepositHistory = async (req, res) => {
  try {
    const history = await DepositRequest.find({
      status: { $in: ["approved", "rejected"] }
    })
      .populate("user", "nickname phone")
      .sort({ createdAt: -1 });

    res.json({
      success: true,
      history
    });
  } catch (err) {
    console.error("getDepositHistory error:", err);
    res.status(500).json({
      success: false,
      message: "Failed to load deposit history"
    });
  }
};

/* ======================================================
   📜 WITHDRAW HISTORY (APPROVED + REJECTED)
====================================================== */
exports.getWithdrawHistory = async (req, res) => {
  try {
    const history = await WithdrawRequest.find({
      status: { $in: ["approved", "rejected"] }
    })
      .populate("user", "nickname phone")
      .sort({ createdAt: -1 });

    res.json({
      success: true,
      history
    });
  } catch (err) {
    console.error("getWithdrawHistory error:", err);
    res.status(500).json({
      success: false,
      message: "Failed to load withdraw history"
    });
  }
};


/* ======================================================
   ✏️ ADMIN → EDIT USER (ALL USERS SECTION)
   GET /admin/users/:id/edit-details
   PUT /admin/users/:id/edit-details
   Edits: username, email, phone, login password, invitation code,
          KYC information (images excluded),
          platform-wise withdrawal wallets (name, number, withdraw password)
====================================================== */
const WITHDRAW_METHODS_EDIT = ["bkash", "nagad", "rocket", "upay"];
const EDIT_PHONE_REGEX = /^\+?[0-9]{7,15}$/;
const EDIT_USERNAME_REGEX = /^[A-Za-z0-9_.-]{3,30}$/;
const EDIT_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const KYC_DOCUMENT_TYPES = ["national_id", "passport", "drivers_license"];
const KYC_STATUSES = ["pending", "approved", "rejected"];

exports.getUserEditDetails = async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: "Invalid user id" });
    }

    const user = await User.findById(id).select(
      "+withdrawPasswordHash +withdrawalWallets.passwordHash"
    );

    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    // Hash kabhi frontend ko nahi jata - sirf "password set hai ya nahi"
    const wallets = user.getWithdrawWallets().map((w) => ({
      method: w.method,
      name: w.name || "",
      number: w.number || "",
      hasPassword: !!w.passwordHash,
      legacy: !!w.legacy
    }));

    const kycDoc = await Kyc.findOne({ user: user._id }).select("+idNumber");

    const kyc = kycDoc
      ? {
          _id: kycDoc._id,
          fullName: kycDoc.fullName || "",
          kycEmail: kycDoc.kycEmail || "",
          idNumber: kycDoc.idNumber || "",
          dateOfBirth: kycDoc.dateOfBirth
            ? new Date(kycDoc.dateOfBirth).toISOString().slice(0, 10)
            : "",
          address: kycDoc.address || "",
          country: kycDoc.country || "",
          documentType: kycDoc.documentType || "national_id",
          status: kycDoc.status || "pending",
          rejectionReason: kycDoc.rejectionReason || ""
        }
      : null;

    return res.json({
      success: true,
      user: {
        _id: user._id,
        username: user.nickname || "",
        email: user.email || "",
        phone: user.phone || "",
        password: user.password1 || "",
        invitationCode: user.invitationCode || "",
        creditScore: user.creditScore ?? 100,
        role: user.role || "user"
      },
      wallets,
      kyc
    });
  } catch (err) {
    console.error("getUserEditDetails error:", err);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

exports.updateUserEditDetails = async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: "Invalid user id" });
    }

    const body = req.body || {};

    const user = await User.findById(id).select(
      "+withdrawPasswordHash +withdrawalWallets.passwordHash"
    );

    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    const fail = (message) =>
      res.status(400).json({ success: false, message });

    /* ---------- USERNAME ---------- */
    if (body.username !== undefined) {
      const username = String(body.username).trim();

      if (!EDIT_USERNAME_REGEX.test(username)) {
        return fail("Username must be 3-30 characters (letters, numbers, _ . -)");
      }

      if (username !== user.nickname) {
        const taken = await User.findOne({ nickname: username, _id: { $ne: user._id } });
        if (taken) return fail("Username already taken");
        user.nickname = username;
      }
    }

    /* ---------- EMAIL ---------- */
    if (body.email !== undefined) {
      const email = String(body.email).trim().toLowerCase();

      if (email && !EDIT_EMAIL_REGEX.test(email)) {
        return fail("Please enter a valid email address");
      }

      if (email !== (user.email || "")) {
        if (email) {
          const taken = await User.findOne({ email, _id: { $ne: user._id } });
          if (taken) return fail("Email already registered");
        }
        user.email = email;
      }
    }

    /* ---------- PHONE ---------- */
    if (body.phone !== undefined) {
      const phone = String(body.phone).trim().replace(/[\s-]/g, "");

      if (phone && !EDIT_PHONE_REGEX.test(phone)) {
        return fail("Please enter a valid phone number");
      }

      if (phone !== (user.phone || "")) {
        if (phone) {
          const taken = await User.findOne({ phone, _id: { $ne: user._id } });
          if (taken) return fail("Phone number already registered");
        }
        user.phone = phone;
      }
    }

    /* ---------- LOGIN PASSWORD (password1 + loginPassword hash) ---------- */
    if (body.password !== undefined) {
      const password = String(body.password);

      if (password && password !== user.password1) {
        if (password.length < 6) {
          return fail("Password must be at least 6 characters");
        }
        user.password1 = password;
        user.loginPassword = await bcrypt.hash(password, 10);
      }
    }

    /* ---------- INVITATION CODE ---------- */
    if (body.invitationCode !== undefined) {
      const code = String(body.invitationCode).trim().toUpperCase();

      if (!code) return fail("Invitation code is required");

      user.invitationCode = code;
    }

    /* ---------- CREDIT SCORE ---------- */
    if (body.creditScore !== undefined && body.creditScore !== "") {
      const score = Number(body.creditScore);

      if (!Number.isFinite(score) || score < 0) {
        return fail("Credit score must be a number (0 or more)");
      }

      user.creditScore = score;
    }

    /* ---------- WITHDRAWAL WALLETS (platform-wise) ---------- */
    if (Array.isArray(body.wallets)) {
      const current = user.getWithdrawWallets(); // legacy bhi include hota hai
      const next = [];

      for (const method of WITHDRAW_METHODS_EDIT) {
        const input = body.wallets.find(
          (w) => String((w && w.method) || "").toLowerCase() === method
        );
        const existing = current.find((w) => w.method === method);

        // Is platform ke liye kuch nahi aaya -> jaisa hai waisa rakho
        if (!input) {
          if (existing && !existing.legacy) {
            next.push({
              method,
              name: existing.name,
              number: existing.number,
              passwordHash: existing.passwordHash,
              createdAt: existing.createdAt || new Date()
            });
          }
          continue;
        }

        const name = String(input.name || "").trim();
        const number = String(input.number || "").trim().replace(/[\s-]/g, "");
        const password = String(input.password || "");

        // Name + number dono khali -> wallet remove
        if (!name && !number) {
          if (existing && existing.legacy) {
            user.withdrawalDetails = { name: "", number: "" };
            user.withdrawPasswordHash = undefined;
          }
          continue;
        }

        if (name.length < 2 || name.length > 50) {
          return fail(`${method}: name must be 2-50 characters`);
        }

        if (!EDIT_PHONE_REGEX.test(number)) {
          return fail(`${method}: please enter a valid wallet number`);
        }

        let passwordHash = existing ? existing.passwordHash : undefined;

        if (password) {
          if (password.length < 6 || password.length > 100) {
            return fail(`${method}: withdraw password must be 6-100 characters`);
          }
          passwordHash = await bcrypt.hash(password, 10);
        }

        if (!passwordHash) {
          return fail(`${method}: withdraw password is required`);
        }

        // Legacy wallet ab platform-wise array me aa gaya -> purana clear
        if (existing && existing.legacy) {
          user.withdrawalDetails = { name: "", number: "" };
          user.withdrawPasswordHash = undefined;
        }

        next.push({
          method,
          name,
          number,
          passwordHash,
          createdAt: (existing && existing.createdAt) || new Date()
        });
      }

      user.withdrawalWallets = next;
    }

    /* ---------- KYC (images excluded) ---------- */
    let kycDoc = null;

    if (body.kyc && typeof body.kyc === "object") {
      kycDoc = await Kyc.findOne({ user: user._id }).select("+idNumber");

      if (!kycDoc) {
        return fail("This user has no KYC record to edit");
      }

      const k = body.kyc;

      if (k.fullName !== undefined) kycDoc.fullName = String(k.fullName).trim();
      if (k.kycEmail !== undefined) kycDoc.kycEmail = String(k.kycEmail).trim().toLowerCase();
      if (k.idNumber !== undefined) kycDoc.idNumber = String(k.idNumber).trim();
      if (k.address !== undefined) kycDoc.address = String(k.address).trim();
      if (k.country !== undefined) kycDoc.country = String(k.country).trim();

      if (k.dateOfBirth !== undefined && k.dateOfBirth !== "") {
        const dob = new Date(k.dateOfBirth);
        if (isNaN(dob.getTime())) return fail("Invalid KYC date of birth");
        kycDoc.dateOfBirth = dob;
      }

      if (k.documentType !== undefined) {
        if (!KYC_DOCUMENT_TYPES.includes(k.documentType)) {
          return fail("Invalid KYC document type");
        }
        kycDoc.documentType = k.documentType;
      }

      if (k.rejectionReason !== undefined) {
        kycDoc.rejectionReason = String(k.rejectionReason).trim();
      }

      if (k.status !== undefined && k.status !== kycDoc.status) {
        if (!KYC_STATUSES.includes(k.status)) {
          return fail("Invalid KYC status");
        }

        kycDoc.status = k.status;
        kycDoc.reviewedAt = k.status === "pending" ? null : new Date();

        // User.kycStatus ko KYC status ke saath sync rakho (approved -> VIP 1 unlock)
        user.kycStatus = k.status;
      }

      if (kycDoc.status !== "rejected") {
        kycDoc.rejectionReason = "";
      }

      await kycDoc.validate();
    }

    await user.save();

    if (kycDoc) {
      await kycDoc.save();
    }

    return res.json({
      success: true,
      message: "User updated successfully"
    });
  } catch (err) {
    if (err && err.code === 11000) {
      const field = Object.keys(err.keyPattern || {})[0];
      const label =
        field === "email" ? "Email" :
        field === "phone" ? "Phone number" :
        "Value";

      return res.status(400).json({
        success: false,
        message: `${label} already registered`
      });
    }

    if (err && err.name === "ValidationError") {
      return res.status(400).json({
        success: false,
        message: Object.values(err.errors || {})
          .map((e) => e.message)
          .join(", ") || "Validation failed"
      });
    }

    console.error("updateUserEditDetails error:", err);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

/* ======================================================
   🔒 WITHDRAW SYSTEM (ADMIN) – lock / unlock per user
   GET /admin/withdraw-system/users
   PUT /admin/withdraw-system/users/:id/lock   body: { locked: true|false }
====================================================== */
exports.getWithdrawSystemUsers = async (req, res) => {
  try {
    const users = await User.find({})
      .select("nickname phone role withdrawLocked createdAt")
      .sort({ createdAt: -1 });

    res.json({
      success: true,
      users: users.map((u) => ({
        _id: u._id,
        username: u.nickname || "",
        phone: u.phone || "",
        role: u.role || "user",
        withdrawLocked: !!u.withdrawLocked
      }))
    });
  } catch (err) {
    console.error("getWithdrawSystemUsers error:", err);
    res.status(500).json({ success: false, message: "Failed to load users" });
  }
};

exports.setWithdrawLock = async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: "Invalid user id" });
    }

    const locked = req.body && req.body.locked === true;

    const user = await User.findByIdAndUpdate(
      id,
      { $set: { withdrawLocked: locked } },
      { new: true }
    ).select("nickname withdrawLocked");

    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }

    res.json({
      success: true,
      message: locked ? "Withdraw locked" : "Withdraw unlocked",
      withdrawLocked: !!user.withdrawLocked
    });
  } catch (err) {
    console.error("setWithdrawLock error:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
};