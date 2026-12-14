// /backend/routes/gatewayRoutes.js
// server.js me:  app.use("/api/gateway", require("./routes/gatewayRoutes"));
// (server.js mein express.json ke saath rawBody save karna zaroori hai: neeche README / server.js dekho)
const router = require("express").Router();
const gatewayAuth = require("../middleware/gatewayAuth");
const { smsWebhook, heartbeat } = require("../controllers/gatewayController");

router.post("/sms-webhook", gatewayAuth, smsWebhook);
router.route("/heartbeat").get(heartbeat).post(heartbeat);

module.exports = router;
