// backend/controllers/orderCsvController.js
//
// CSV format (ab platform ki jagah sirf "task"):
//
// platform,title,amount,commission,totalProfit,orderType,image,images
// task,Wireless Earbuds,120,4.8,4.8,single,earbuds.jpg,
// task,Combo Pack,300,12,12,combine,,a.jpg,b.jpg
//
// `platform` column optional hai. Khali ho ya na ho to "task" maana jayega.
// Agar likha ho to sirf "task" allowed hai
// (purane amazon / alibaba / aliexpress bhi chalenge, backward compatibility ke liye).

const csv = require("csvtojson");
const Order = require("../models/Order");
const User = require("../models/User");

const ALLOWED_PLATFORMS = ["task", "amazon", "alibaba", "aliexpress"];

exports.uploadCsvController = async (req, res) => {
  try {
    const { nickname } = req.body;

    if (!nickname || nickname.trim() === "") {
      return res.status(400).json({
        success: false,
        message: "Nickname is required"
      });
    }

    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "CSV file missing"
      });
    }

    // FIND USER BY NICKNAME
    const user = await User.findOne({
      nickname: nickname.trim()
    });

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found"
      });
    }

    const assignedTo = user._id;

    const rows = await csv().fromFile(req.file.path);

    if (!rows.length) {
      return res.status(400).json({
        success: false,
        message: "CSV is empty"
      });
    }

    // ============================================
    // VALIDATE + PREPARE ALL ROWS FIRST
    // Koi bhi row galat ho to kuch bhi save nahi hota,
    // taaki half upload na ho.
    // ============================================
    const docs = [];

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const line = i + 2; // header line = 1

      const platform = (row.platform || "task")
        .toString()
        .trim()
        .toLowerCase();

      if (!ALLOWED_PLATFORMS.includes(platform)) {
        return res.status(400).json({
          success: false,
          message: `Row ${line}: invalid value "${row.platform}". Use "task".`
        });
      }

      if (!row.title || !String(row.title).trim()) {
        return res.status(400).json({
          success: false,
          message: `Row ${line}: title is missing`
        });
      }

      const amount = Number(row.amount);
      const commission = Number(row.commission || 0);
      const totalProfit = Number(
        row.totalProfit !== undefined && row.totalProfit !== ""
          ? row.totalProfit
          : commission
      );

      if (
        !Number.isFinite(amount) || amount <= 0 ||
        !Number.isFinite(commission) || commission < 0 ||
        !Number.isFinite(totalProfit) || totalProfit < 0
      ) {
        return res.status(400).json({
          success: false,
          message: `Row ${line}: invalid amount or commission`
        });
      }

      const orderType = (row.orderType || "single")
        .toString()
        .trim()
        .toLowerCase();

      if (!["single", "combine"].includes(orderType)) {
        return res.status(400).json({
          success: false,
          message: `Row ${line}: invalid orderType`
        });
      }

      docs.push({
        platform,
        title: String(row.title).trim(),
        amount,
        commission,
        totalProfit,
        orderType,
        assignedTo,
        image: row.image || "",
        images: row.images
          ? row.images
              .split(",")
              .map(img => img.trim())
              .filter(Boolean)
          : []
      });
    }

    // ============================================
    // ORDER INDEX PER USER (saare tasks ek hi sequence me)
    // ============================================
    const lastOrder = await Order.findOne({
      assignedTo
    }).sort({ orderIndex: -1 });

    let orderIndex = lastOrder ? lastOrder.orderIndex + 1 : 1;

    // ============================================
    // CREATE TASK ORDERS
    // ============================================
    for (const doc of docs) {
      await Order.create({
        ...doc,
        orderIndex: orderIndex++,

        // availability
        status: "active",

        // history status
        recordStatus: "available",
        incompleteReason: "",
        availableBalanceAtAttempt: 0,
        balanceGap: 0,
        lastAttemptAt: null,
        incompleteAt: null,
        completedAt: null,
        submissionCount: 0
      });
    }

    return res.json({
      success: true,
      message: `${docs.length} tasks uploaded successfully`
    });

  } catch (err) {
    console.error("CSV upload error:", err);

    return res.status(500).json({
      success: false,
      message: "CSV upload failed"
    });
  }
};