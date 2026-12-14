// /backend/services/depositCredit.js
// Deposit approve + user ka balance add. Admin approve aur auto-approve dono yahi use karte hain,
// taaki balance add karne ka tareeka ek hi rahe (User.totalBalance).
const MobileDeposit = require("../models/MobileDeposit");
const User = require("../models/User");

/**
 * Atomic: deposit ko `fromStatuses` mein se kisi se "approved" karta hai, phir balance add.
 * Do jagah se ek saath aaye (admin + auto) to sirf ek jeetega, balance ek hi baar add hoga.
 * Balance add fail ho to status wapas pehle jaisa.
 * @returns {Promise<{ok:boolean, reason?:string, credit?:number, deposit?:object}>}
 */
async function approveAndCredit(depositId, { fromStatuses, approvedBy, reviewerId = null, matchedSms = null, note } = {}) {
  const set = {
    status: "approved",
    approvedBy,
    reviewedAt: new Date(),
    reviewedBy: reviewerId || null
  };
  if (matchedSms) set.matchedSms = matchedSms;
  if (note !== undefined) set.adminNote = note;

  // new:false => purani (approve se pehle wali) doc milti hai
  const prev = await MobileDeposit.findOneAndUpdate(
    { _id: depositId, status: { $in: fromStatuses } },
    { $set: set },
    { new: false }
  );
  if (!prev) return { ok: false, reason: "not_in_status" };

  const credit = prev.adminAmount ?? prev.amount;

  try {
    const user = await User.findByIdAndUpdate(prev.user, { $inc: { totalBalance: credit } });
    if (!user) throw new Error("User not found");
  } catch (err) {
    // Balance add nahi hua -> status wapas
    await MobileDeposit.updateOne(
      { _id: prev._id, status: "approved" },
      {
        $set: {
          status: prev.status,
          approvedBy: "",
          reviewedAt: prev.reviewedAt || null,
          reviewedBy: prev.reviewedBy || null,
          adminNote: prev.adminNote || ""
        },
        $unset: { matchedSms: "" }
      }
    );
    console.error("approveAndCredit credit error:", err);
    return { ok: false, reason: "credit_failed" };
  }

  await MobileDeposit.updateOne({ _id: prev._id }, { $set: { creditedAt: new Date() } });
  return { ok: true, credit, deposit: prev };
}

module.exports = { approveAndCredit };
