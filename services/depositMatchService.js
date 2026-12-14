// /backend/services/depositMatchService.js
// SMS (SmsLog) aur deposit (MobileDeposit) ko match karke auto-approve.
// Dono taraf se bulaya jata hai: (1) SMS aane par, (2) user TXID submit karne par.
// Jo bhi pehle ho, doosra aate hi match ho jata hai.
const MobileDeposit = require("../models/MobileDeposit");
const SmsLog = require("../models/SmsLog");
const cfg = require("./gatewayConfig");
const { evaluateMatch } = require("./matchRules");
const { approveAndCredit } = require("./depositCredit");

const MATCHABLE = ["verifying", "pending"];

// Ye reasons mein SMS mila par kuch alag hai -> "verifying" wale ko turant admin review mein bhejo
const REVIEW_REASONS = {
  amount: "SMS ka amount alag hai",
  device: "SMS dusre phone par aaya",
  sms_before_deposit: "SMS deposit shuru hone se pehle ka hai",
  sms_after_expiry: "SMS deposit ke 15 minute ke baad aaya"
};

const ms = (d) => new Date(d).getTime();

const toRuleDeposit = (d) => ({
  status: d.status,
  method: d.method,
  amount: d.amount,
  txid: d.txid,
  deviceId: d.deviceId,
  createdAt: ms(d.createdAt),
  expiresAt: ms(d.expiresAt)
});

const toRuleSms = (s) => ({
  method: s.method,
  amount: s.amount,
  txid: s.txid,
  deviceId: s.deviceId,
  receivedAt: ms(s.receivedAt),
  usedBy: s.usedBy ? String(s.usedBy) : null,
  depositable: true
});

async function moveToReview(deposit, sms, note) {
  await MobileDeposit.updateOne(
    { _id: deposit._id, status: "verifying" },
    { $set: { status: "pending", adminNote: note, matchedSms: sms ? sms._id : null } }
  );
}

async function autoApprove(deposit, sms) {
  // 1) SMS ko is deposit ke naam claim karo (ek SMS = ek hi baar)
  const claimed = await SmsLog.findOneAndUpdate(
    { _id: sms._id, usedBy: null },
    { $set: { usedBy: deposit._id } },
    { new: true }
  );
  if (!claimed) return { matched: false, reason: "sms_already_used" };

  // 2) deposit approve + balance add
  const result = await approveAndCredit(deposit._id, {
    fromStatuses: MATCHABLE,
    approvedBy: "auto",
    matchedSms: sms._id,
    note: "Auto-approved (SMS match)"
  });

  if (!result.ok) {
    // approve nahi hua (admin ne pehle reject kiya, ya credit fail) -> SMS wapas free
    await SmsLog.updateOne({ _id: sms._id, usedBy: deposit._id }, { $set: { usedBy: null } });
    return { matched: false, reason: result.reason };
  }
  return { matched: true, credit: result.credit };
}

async function evaluateAndApply(deposit, sms) {
  // Admin ne amount badla hai to admin ka kaam hai, auto-approve nahi
  if (deposit.adminAmount != null) return { matched: false, reason: "admin_amount_set" };

  const verdict = evaluateMatch(toRuleDeposit(deposit), toRuleSms(sms), {
    allowedDepositStatuses: MATCHABLE,
    maxAutoAmount: cfg.AUTO_APPROVE_MAX_AMOUNT,
    clockSkewMs: cfg.CLOCK_SKEW_MS
  });

  if (!verdict.ok) {
    if (deposit.status === "verifying" && REVIEW_REASONS[verdict.reason]) {
      await moveToReview(deposit, sms, `Auto-match fail: ${REVIEW_REASONS[verdict.reason]} (SMS: ${sms.amount} BDT)`);
      return { matched: false, reason: verdict.reason, movedToReview: true };
    }
    return { matched: false, reason: verdict.reason };
  }

  if (verdict.action === "review") {
    if (deposit.status === "verifying") {
      await moveToReview(
        deposit,
        sms,
        `Bada amount (${deposit.amount} BDT): auto-approve nahi, admin approve karein. SMS match ho gaya.`
      );
    }
    return { matched: false, reason: "needs_review", movedToReview: deposit.status === "verifying" };
  }

  return autoApprove(deposit, sms);
}

// SMS aaya -> is TXID ka deposit dhoondo
async function matchSms(sms) {
  const deposit = await MobileDeposit.findOne({
    method: sms.method,
    txid: sms.txid,
    status: { $in: MATCHABLE }
  });
  if (!deposit) return { matched: false, reason: "no_deposit" };
  // Manual (unmapped number) deposit ko auto nahi chhedte
  if (!deposit.autoVerify) return { matched: false, reason: "manual_deposit" };
  return evaluateAndApply(deposit, sms);
}

// User ne TXID submit kiya -> is TXID ka SMS pehle aa chuka ho to turant match
async function matchDeposit(deposit) {
  if (!deposit.autoVerify || !deposit.txid) return { matched: false, reason: "manual_deposit" };
  const sms = await SmsLog.findOne({ method: deposit.method, txid: deposit.txid });
  if (!sms) return { matched: false, reason: "no_sms" };
  return evaluateAndApply(deposit, sms);
}

module.exports = { matchSms, matchDeposit, MATCHABLE };
