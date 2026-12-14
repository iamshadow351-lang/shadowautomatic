// /backend/jobs/mobileDepositJobs.js
// Har minute:
//   1) initiated + time khatam            -> expired
//   2) verifying + SMS ka wait poora hua  -> pending (admin review). Baad mein SMS aaye to phir bhi auto-approve ho sakta hai.
const cron = require("node-cron");
const MobileDeposit = require("../models/MobileDeposit");
const cfg = require("../services/gatewayConfig");

async function runMobileDepositJobsOnce() {
  const now = Date.now();

  const expired = await MobileDeposit.updateMany(
    { status: "initiated", expiresAt: { $lt: new Date(now) } },
    { $set: { status: "expired" } }
  );

  const toReview = await MobileDeposit.updateMany(
    { status: "verifying", submittedAt: { $lt: new Date(now - cfg.VERIFY_REVIEW_AFTER_MS) } },
    {
      $set: {
        status: "pending",
        adminNote: "Auto-match: SMS abhi tak nahi mila. Admin review (SMS baad mein aaye to auto-approve ho jayega)."
      }
    }
  );

  return { expired: expired.modifiedCount, movedToReview: toReview.modifiedCount };
}

let started = false;
function startMobileDepositJobs() {
  if (started) return;
  started = true;
  cron.schedule("* * * * *", async () => {
    try {
      await runMobileDepositJobsOnce();
    } catch (err) {
      console.error("mobileDepositJobs error:", err);
    }
  });
}

module.exports = { startMobileDepositJobs, runMobileDepositJobsOnce };
