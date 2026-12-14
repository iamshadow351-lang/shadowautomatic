// /backend/controllers/mobileDepositController.js
// Mobile wallet (bKash / Nagad / Rocket / Upay) deposit system.
//   bKash / Nagad -> SMS-gateway se auto-verify (jis number ka phone juda ho aur online ho)
//   Rocket / Upay (aur jis number ka phone nahi juda) -> pehle jaisa admin manual review
// Purana deposit / usdt-deposit code isko touch nahi karta.
const mongoose = require("mongoose");
const PaymentNumber = require("../models/PaymentNumber");
const MobileDeposit = require("../models/MobileDeposit");
const GatewayDevice = require("../models/GatewayDevice");
const cfg = require("../services/gatewayConfig");
const { approveAndCredit } = require("../services/depositCredit");
const { matchDeposit } = require("../services/depositMatchService");

const METHODS = ["bkash", "nagad", "rocket", "upay", "bank"];
const PAY_TYPES = ["cashout", "sendmoney", "merchant"];
const MAX_NUMBERS_PER_TYPE = 10; // ek method + type par maximum numbers
const MIN_DEPOSIT = 100; // Deposit.tsx ke MIN_DEPOSIT jaisa
const PAY_TIMEOUT_SECONDS = 15 * 60; // Deposit.tsx ke timer jaisa (15:00)

const isId = (id) => mongoose.isValidObjectId(id);

// Bank me sirf "sendmoney" type hota hai
const normalizeType = (method, payType) =>
  method === "bank" ? "sendmoney" : payType;

const validAmount = (value) => {
  const clean = String(value ?? "").trim();
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(clean)) return null;
  const num = Number(clean);
  return Number.isFinite(num) && num > 0 ? num : null;
};

const validNumberText = (value) => {
  const clean = String(value ?? "").trim();
  if (clean.length < 5 || clean.length > 40) return null;
  if (!/^[A-Za-z0-9+\-\s]+$/.test(clean)) return null;
  return clean;
};

// Timer khatam ho chuki "initiated" requests ko expired mark karo
const expireStale = () =>
  MobileDeposit.updateMany(
    { status: "initiated", expiresAt: { $lt: new Date() } },
    { $set: { status: "expired" } }
  );

// Internal status -> frontend (Deposit.tsx) ke naam
//   initiated -> "pending" (payment ka intezar), pending -> "review" (admin dekhega)
const publicStatus = (s) => {
  if (s === "initiated") return "pending";
  if (s === "pending") return "review";
  return s; // verifying / approved / rejected / expired
};

// Gateway phone se jude PaymentNumbers: numberId -> { deviceId, online }
const numberDeviceState = async () => {
  const devices = await GatewayDevice.find({})
    .select("deviceId isActive lastSeen paymentNumbers")
    .lean();
  const now = Date.now();
  const map = new Map();
  for (const d of devices) {
    const online =
      !!d.isActive && !!d.lastSeen && now - new Date(d.lastSeen).getTime() <= cfg.DEVICE_STALE_MS;
    for (const nid of d.paymentNumbers || []) {
      const key = String(nid);
      const prev = map.get(key);
      if (!prev || (!prev.online && online)) map.set(key, { deviceId: d.deviceId, online });
    }
  }
  return map;
};

// Offline phone wale auto numbers: users ko mat dikhao (wo paise bhejenge aur SMS kisi ko nahi milega)
const blockedNumberIds = async (stateMap) => {
  const offline = [...stateMap.entries()].filter(([, v]) => !v.online).map(([k]) => k);
  if (!offline.length) return [];
  const rows = await PaymentNumber.find({
    _id: { $in: offline },
    method: { $in: cfg.AUTO_METHODS }
  })
    .select("_id")
    .lean();
  return rows.map((r) => r._id);
};

const numberDto = (n, state) => ({
  id: String(n._id),
  method: n.method,
  payType: n.payType,
  number: n.number,
  label: n.label || "",
  isActive: n.isActive,
  usageCount: n.usageCount || 0,
  // Gateway (SMS auto-verify) info; purana admin panel ise ignore karta hai
  deviceId: state ? state.deviceId : "",
  deviceOnline: state ? state.online : false
});

/* ======================================================
   USER → kaun se method / type available hain
   GET /api/mobile-deposit/available
   Sirf wahi jinke paas kam se kam 1 active number hai
====================================================== */
exports.getAvailable = async (req, res) => {
  try {
    const stateMap = await numberDeviceState();
    const blocked = (await blockedNumberIds(stateMap)).map(
      (id) => new mongoose.Types.ObjectId(String(id))
    );

    const rows = await PaymentNumber.aggregate([
      { $match: { isActive: true, _id: { $nin: blocked } } },
      { $group: { _id: { method: "$method", payType: "$payType" } } }
    ]);

    const available = {};
    rows.forEach((row) => {
      const { method, payType } = row._id;
      if (!available[method]) available[method] = [];
      available[method].push(payType);
    });

    return res.json({ success: true, available });
  } catch (err) {
    console.error("mobile getAvailable error:", err);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

/* ======================================================
   USER → amount dalkar "Show number" dabane par
   POST /api/mobile-deposit/start   { method, payType, amount }
   Number chunta hai (round-robin), request banata hai, 15 min ka timer
====================================================== */
exports.startDeposit = async (req, res) => {
  try {
    const { method, payType, amount } = req.body || {};

    if (!METHODS.includes(method)) {
      return res
        .status(400)
        .json({ success: false, message: "সঠিক পেমেন্ট পদ্ধতি নির্বাচন করুন।" });
    }

    const type = normalizeType(method, payType);
    if (!PAY_TYPES.includes(type)) {
      return res
        .status(400)
        .json({ success: false, message: "অনুগ্রহ করে পেমেন্টের ধরন নির্বাচন করুন।" });
    }

    const cleanAmount = validAmount(amount);
    if (!cleanAmount) {
      return res.status(400).json({ success: false, message: "সঠিক পরিমাণ লিখুন।" });
    }
    if (cleanAmount < MIN_DEPOSIT) {
      return res.status(400).json({
        success: false,
        message: `সর্বনিম্ন ডিপোজিট ${MIN_DEPOSIT} BDT।`
      });
    }

    // Is user ki purani adhuri requests band
    await MobileDeposit.updateMany(
      { user: req.user.id, status: "initiated" },
      { $set: { status: "expired" } }
    );

    // Offline gateway phone ke numbers chhod do
    const stateMap = await numberDeviceState();
    const blocked = await blockedNumberIds(stateMap);

    // Sabse kam use hua active number (atomic) -> load barabar bantta hai
    const picked = await PaymentNumber.findOneAndUpdate(
      { method, payType: type, isActive: true, _id: { $nin: blocked } },
      { $inc: { usageCount: 1 } },
      { sort: { usageCount: 1, _id: 1 }, new: true }
    );

    if (!picked) {
      return res.status(400).json({
        success: false,
        message: "এই মুহূর্তে এই পদ্ধতিটি চালু নেই। অন্য পদ্ধতি বেছে নিন।"
      });
    }

    const expiresAt = new Date(Date.now() + PAY_TIMEOUT_SECONDS * 1000);

    // Auto-verify tabhi jab method bKash/Nagad ho aur number ka phone online ho
    const state = stateMap.get(String(picked._id));
    const autoVerify = cfg.AUTO_METHODS.includes(method) && !!state && state.online;

    const deposit = await MobileDeposit.create({
      user: req.user.id,
      method,
      payType: type,
      amount: cleanAmount,
      paymentNumber: picked._id,
      number: picked.number,
      autoVerify,
      deviceId: autoVerify ? state.deviceId : "",
      expiresAt
    });

    return res.status(201).json({
      success: true,
      depositId: String(deposit._id),
      number: picked.number,
      label: picked.label || "",
      amount: cleanAmount,
      secondsLeft: PAY_TIMEOUT_SECONDS,
      expiresAt
    });
  } catch (err) {
    console.error("mobile startDeposit error:", err);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

/* ======================================================
   USER → TXID submit
   POST /api/mobile-deposit/:id/submit   { txid }
   Auto (bKash/Nagad + online phone): status "verifying", SMS se match
   Manual: status "pending" (admin review) - pehle jaisa
====================================================== */
exports.submitTxid = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isId(id)) {
      return res.status(400).json({ success: false, message: "Invalid request" });
    }

    // Spaces hata do (copy-paste mein aa jate hain), UPPERCASE
    const txid = String(req.body?.txid ?? "").replace(/\s+/g, "").toUpperCase();
    if (!/^[A-Z0-9]{6,20}$/.test(txid)) {
      return res
        .status(400)
        .json({ success: false, message: "সঠিক ট্রানজেকশন আইডি বসান।" });
    }

    // Sirf apni, "initiated" aur time khatam nahi hui request
    const open = await MobileDeposit.findOne({
      _id: id,
      user: req.user.id,
      status: "initiated",
      expiresAt: { $gt: new Date() }
    }).select("autoVerify");

    let updated = null;
    if (open) {
      try {
        // Atomic: do baar submit ya dusra request beech mein nahi ghus sakta
        updated = await MobileDeposit.findOneAndUpdate(
          {
            _id: id,
            user: req.user.id,
            status: "initiated",
            expiresAt: { $gt: new Date() }
          },
          {
            $set: {
              txid,
              status: open.autoVerify ? "verifying" : "pending",
              submittedAt: new Date()
            }
          },
          { new: true }
        );
      } catch (err) {
        if (err && err.code === 11000) {
          return res.status(409).json({
            success: false,
            message: "এই ট্রানজেকশন আইডি আগেই ব্যবহার করা হয়েছে।"
          });
        }
        throw err;
      }
    }

    if (!updated) {
      const existing = await MobileDeposit.findOne({ _id: id, user: req.user.id });
      if (!existing) {
        return res.status(404).json({ success: false, message: "অনুরোধ পাওয়া যায়নি।" });
      }
      if (existing.status === "initiated" || existing.status === "expired") {
        if (existing.status === "initiated") {
          existing.status = "expired";
          await existing.save();
        }
        return res.status(400).json({
          success: false,
          message: "সময় শেষ হয়ে গেছে। নতুন করে শুরু করুন।"
        });
      }
      return res
        .status(400)
        .json({ success: false, message: "এই অনুরোধ আগেই জমা দেওয়া হয়েছে।" });
    }

    // SMS pehle aa chuka ho to turant approve. Fail ho to bhi user ka submit safe hai
    // (job / SMS aane par / admin review se resolve hoga).
    if (updated.autoVerify) {
      try {
        await matchDeposit(updated);
      } catch (matchErr) {
        console.error("mobile submitTxid matchDeposit error:", matchErr);
      }
    }

    return res.json({
      success: true,
      autoVerify: !!updated.autoVerify,
      message: "জমা দেওয়া হয়েছে! যাচাইয়ের পর ব্যালেন্সে যোগ হবে।"
    });
  } catch (err) {
    console.error("mobile submitTxid error:", err);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

/* ======================================================
   USER → ek deposit ka status (verifying page isi ko poll karta hai)
   GET /api/mobile-deposit/:id/status
   status: pending | verifying | review | approved | rejected | expired
====================================================== */
exports.getStatus = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isId(id)) {
      return res.status(400).json({ success: false, message: "Invalid request" });
    }
    const d = await MobileDeposit.findOne({ _id: id, user: req.user.id }).select(
      "status amount adminAmount expiresAt"
    );
    if (!d) {
      return res.status(404).json({ success: false, message: "অনুরোধ পাওয়া যায়নি।" });
    }
    return res.json({
      success: true,
      status: publicStatus(d.status),
      amount: d.adminAmount ?? d.amount
    });
  } catch (err) {
    console.error("mobile getStatus error:", err);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

/* ======================================================
   USER → apni mobile deposit history
   GET /api/mobile-deposit/my
====================================================== */
exports.getMyDeposits = async (req, res) => {
  try {
    await expireStale();

    const rows = await MobileDeposit.find({
      user: req.user.id,
      status: { $in: ["verifying", "pending", "approved", "rejected"] }
    })
      .sort({ createdAt: -1 })
      .limit(30);

    const deposits = rows.map((d) => ({
      id: String(d._id),
      method: d.method,
      payType: d.payType,
      amount: d.adminAmount ?? d.amount,
      status: publicStatus(d.status),
      createdAt: d.createdAt
    }));

    return res.json({ success: true, deposits });
  } catch (err) {
    console.error("mobile getMyDeposits error:", err);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

/* ======================================================
   ADMIN → payment numbers
====================================================== */

// GET /api/mobile-deposit/admin/numbers
exports.adminListNumbers = async (req, res) => {
  try {
    const numbers = await PaymentNumber.find().sort({
      method: 1,
      payType: 1,
      createdAt: 1
    });
    const stateMap = await numberDeviceState();
    return res.json({
      success: true,
      max: MAX_NUMBERS_PER_TYPE,
      numbers: numbers.map((n) => numberDto(n, stateMap.get(String(n._id))))
    });
  } catch (err) {
    console.error("adminListNumbers error:", err);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

// POST /api/mobile-deposit/admin/numbers   { method, payType, number, label }
exports.adminAddNumber = async (req, res) => {
  try {
    const { method, payType, number, label } = req.body || {};

    if (!METHODS.includes(method)) {
      return res.status(400).json({ success: false, message: "Invalid method" });
    }
    const type = normalizeType(method, payType);
    if (!PAY_TYPES.includes(type)) {
      return res.status(400).json({ success: false, message: "Invalid payment type" });
    }

    const cleanNumber = validNumberText(number);
    if (!cleanNumber) {
      return res.status(400).json({
        success: false,
        message: "Enter a valid number (5-40 characters, letters/digits only)"
      });
    }

    const count = await PaymentNumber.countDocuments({ method, payType: type });
    if (count >= MAX_NUMBERS_PER_TYPE) {
      return res.status(400).json({
        success: false,
        message: `Maximum ${MAX_NUMBERS_PER_TYPE} numbers allowed for this type`
      });
    }

    const dup = await PaymentNumber.findOne({
      method,
      payType: type,
      number: cleanNumber
    });
    if (dup) {
      return res
        .status(409)
        .json({ success: false, message: "This number is already added" });
    }

    const created = await PaymentNumber.create({
      method,
      payType: type,
      number: cleanNumber,
      label: String(label ?? "").trim().slice(0, 60)
    });

    return res.status(201).json({ success: true, number: numberDto(created) });
  } catch (err) {
    console.error("adminAddNumber error:", err);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

// PUT /api/mobile-deposit/admin/numbers/:id   { number?, label?, isActive? }
exports.adminUpdateNumber = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isId(id)) {
      return res.status(400).json({ success: false, message: "Invalid id" });
    }

    const doc = await PaymentNumber.findById(id);
    if (!doc) {
      return res.status(404).json({ success: false, message: "Number not found" });
    }

    const { number, label, isActive } = req.body || {};

    if (number !== undefined) {
      const cleanNumber = validNumberText(number);
      if (!cleanNumber) {
        return res.status(400).json({
          success: false,
          message: "Enter a valid number (5-40 characters, letters/digits only)"
        });
      }
      if (cleanNumber !== doc.number) {
        const dup = await PaymentNumber.findOne({
          method: doc.method,
          payType: doc.payType,
          number: cleanNumber,
          _id: { $ne: doc._id }
        });
        if (dup) {
          return res
            .status(409)
            .json({ success: false, message: "This number is already added" });
        }
        doc.number = cleanNumber;
      }
    }

    if (label !== undefined) doc.label = String(label).trim().slice(0, 60);
    if (isActive !== undefined) doc.isActive = Boolean(isActive);

    await doc.save();
    return res.json({ success: true, number: numberDto(doc) });
  } catch (err) {
    console.error("adminUpdateNumber error:", err);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

// DELETE /api/mobile-deposit/admin/numbers/:id
exports.adminDeleteNumber = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isId(id)) {
      return res.status(400).json({ success: false, message: "Invalid id" });
    }
    const removed = await PaymentNumber.findByIdAndDelete(id);
    if (!removed) {
      return res.status(404).json({ success: false, message: "Number not found" });
    }
    await GatewayDevice.updateMany({}, { $pull: { paymentNumbers: removed._id } });
    return res.json({ success: true });
  } catch (err) {
    console.error("adminDeleteNumber error:", err);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

/* ======================================================
   ADMIN → deposit requests
====================================================== */

const depositDto = (d) => ({
  id: String(d._id),
  username: d.user?.nickname || "",
  phone: d.user?.phone || "",
  method: d.method,
  payType: d.payType,
  amount: d.amount,
  adminAmount: d.adminAmount,
  number: d.number,
  txid: d.txid || "",
  status: d.status,
  adminNote: d.adminNote || "",
  auto: !!d.autoVerify,
  approvedBy: d.approvedBy || "",
  createdAt: d.createdAt,
  submittedAt: d.submittedAt
});

// GET /api/mobile-deposit/admin/deposits?status=active|history
exports.adminListDeposits = async (req, res) => {
  try {
    await expireStale();

    const history = req.query.status === "history";
    const filter = history
      ? { status: { $in: ["approved", "rejected"] } }
      : { status: "pending" };

    const rows = await MobileDeposit.find(filter)
      .populate("user", "nickname phone")
      .sort(history ? { reviewedAt: -1, createdAt: -1 } : { submittedAt: 1 })
      .limit(history ? 200 : 500);

    return res.json({ success: true, deposits: rows.map(depositDto) });
  } catch (err) {
    console.error("adminListDeposits error:", err);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

// PATCH /api/mobile-deposit/admin/deposits/:id/amount   { amount }
exports.adminUpdateAmount = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isId(id)) {
      return res.status(400).json({ success: false, message: "Invalid id" });
    }
    const amount = validAmount(req.body?.amount);
    if (!amount) {
      return res.status(400).json({ success: false, message: "Enter a valid amount" });
    }

    const doc = await MobileDeposit.findOneAndUpdate(
      { _id: id, status: "pending" },
      { $set: { adminAmount: amount } },
      { new: true }
    );
    if (!doc) {
      return res
        .status(400)
        .json({ success: false, message: "Only pending requests can be edited" });
    }
    return res.json({ success: true });
  } catch (err) {
    console.error("adminUpdateAmount error:", err);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

// POST /api/mobile-deposit/admin/deposits/:id/approve
exports.adminApprove = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isId(id)) {
      return res.status(400).json({ success: false, message: "Invalid id" });
    }

    // Atomic: pending -> approved + balance add (double click / auto-match ke saath
    // takraav par bhi balance sirf ek baar add hoga)
    const result = await approveAndCredit(id, {
      fromStatuses: ["pending"],
      approvedBy: "admin",
      reviewerId: req.user?.id || null
    });

    if (!result.ok && result.reason === "credit_failed") {
      return res
        .status(500)
        .json({ success: false, message: "Could not credit user balance" });
    }
    if (!result.ok) {
      return res.status(400).json({
        success: false,
        message: "Request not found or already processed"
      });
    }

    const credit = result.credit;

    return res.json({
      success: true,
      message: `Deposit approved & ${credit} BDT added to balance`
    });
  } catch (err) {
    console.error("adminApprove error:", err);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};

// POST /api/mobile-deposit/admin/deposits/:id/reject   { note? }
exports.adminReject = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isId(id)) {
      return res.status(400).json({ success: false, message: "Invalid id" });
    }

    const doc = await MobileDeposit.findOneAndUpdate(
      { _id: id, status: "pending" },
      {
        $set: {
          status: "rejected",
          reviewedAt: new Date(),
          reviewedBy: req.user?.id || null,
          adminNote: String(req.body?.note ?? "").trim().slice(0, 200)
        }
      },
      { new: true }
    );

    if (!doc) {
      return res.status(400).json({
        success: false,
        message: "Request not found or already processed"
      });
    }

    return res.json({ success: true, message: "Deposit rejected" });
  } catch (err) {
    console.error("adminReject error:", err);
    return res.status(500).json({ success: false, message: "Server error" });
  }
};