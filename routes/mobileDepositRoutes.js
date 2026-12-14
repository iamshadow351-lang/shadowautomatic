// /backend/routes/mobileDepositRoutes.js
// server.js / app.js me:
//   app.use("/api/mobile-deposit", require("./routes/mobileDepositRoutes"));
const router = require("express").Router();

const auth = require("../middleware/authMiddleware");
const adminGuard = require("../middleware/adminGuard");

const {
  getAvailable,
  startDeposit,
  submitTxid,
  getMyDeposits,
  getStatus,
  adminListNumbers,
  adminAddNumber,
  adminUpdateNumber,
  adminDeleteNumber,
  adminListDeposits,
  adminUpdateAmount,
  adminApprove,
  adminReject
} = require("../controllers/mobileDepositController");

// ---------------- USER ----------------
router.get("/available", auth, getAvailable);
router.get("/my", auth, getMyDeposits);
router.post("/start", auth, startDeposit);

// ---------------- ADMIN ----------------
// DHYAN: admin routes par abhi koi asli login nahi hai (admin panel ka login sirf frontend me hota hai).
// adminGuard tab tak band rehta hai jab tak .env me ADMIN_API_KEY set na ho (middleware/adminGuard.js).
router.use("/admin", adminGuard);
router.get("/admin/numbers", adminListNumbers);
router.post("/admin/numbers", adminAddNumber);
router.put("/admin/numbers/:id", adminUpdateNumber);
router.delete("/admin/numbers/:id", adminDeleteNumber);

router.get("/admin/deposits", adminListDeposits);
router.patch("/admin/deposits/:id/amount", adminUpdateAmount);
router.post("/admin/deposits/:id/approve", adminApprove);
router.post("/admin/deposits/:id/reject", adminReject);

// USER: TXID submit + status (":id" wale routes sabse neeche, taaki upar ke routes se na takraye)
router.post("/:id/submit", auth, submitTxid);
router.get("/:id/status", auth, getStatus);

module.exports = router;