#!/usr/bin/env node
// /backend/scripts/gatewayCli.js
// Gateway phone banane / number jodne ka tool. Backend folder se chalao (.env wahin hona chahiye):
//
//   node scripts/gatewayCli.js create-device phone1 "Shop phone"      -> naya phone + secret + heartbeat token
//   node scripts/gatewayCli.js link-number phone1 bkash sendmoney 01711000000 01711000001 01711000002   (ek saath kai number)
//   node scripts/gatewayCli.js unlink-number phone1 bkash sendmoney 01711000000
//   node scripts/gatewayCli.js unlinked                                -> kaun se bkash/nagad number kisi phone se NAHI jude (wo manual hain)
//   node scripts/gatewayCli.js list                                    -> phones + online/offline + numbers
//   node scripts/gatewayCli.js rotate-secret phone1                    -> naya secret (app mein bhi badalna padega)
//   node scripts/gatewayCli.js disable phone1 | enable phone1
//
// Secret sirf ek baar dikhta hai. Kahin share mat karo.
require("dotenv").config();
const crypto = require("crypto");
const mongoose = require("mongoose");
const GatewayDevice = require("../models/GatewayDevice");
const PaymentNumber = require("../models/PaymentNumber");
const cfg = require("../services/gatewayConfig");

const [cmd, ...args] = process.argv.slice(2);
const rand = (n) => crypto.randomBytes(n).toString("hex");

const usage = () => {
  console.log(`Commands:
  create-device <deviceId> [name]
  link-number   <deviceId> <method> <payType> <number> [number2 number3 ...]
  unlink-number <deviceId> <method> <payType> <number> [number2 ...]
  unlinked
  list
  rotate-secret <deviceId>
  disable <deviceId> | enable <deviceId>`);
  process.exit(1);
};

async function findNumber(method, payType, number) {
  if (!cfg.AUTO_METHODS.includes(method)) {
    throw new Error(`Sirf ${cfg.AUTO_METHODS.join(" / ")} auto-verify ho sakte hain (Rocket/Upay manual rehte hain).`);
  }
  const n = await PaymentNumber.findOne({ method, payType, number });
  if (!n) throw new Error("Ye PaymentNumber admin panel mein nahi mila. Pehle wahan add karo (method, type, number bilkul same).");
  return n;
}

async function main() {
  if (!cmd) usage();
  if (!process.env.MONGO_URL) throw new Error("MONGO_URL .env mein nahi mila");
  await mongoose.connect(process.env.MONGO_URL, { dbName: "GrabWebsite" });

  if (cmd === "create-device") {
    const [deviceId, ...nameParts] = args;
    if (!deviceId) usage();
    const secret = rand(32);
    const heartbeatToken = rand(16);
    try {
      await GatewayDevice.create({ deviceId, name: nameParts.join(" "), secret, heartbeatToken });
    } catch (e) {
      if (e && e.code === 11000) throw new Error(`Device "${deviceId}" pehle se hai. Naya secret chahiye to: rotate-secret ${deviceId}`);
      throw e;
    }
    console.log(`\nDevice "${deviceId}" ban gaya. (Ye secret sirf abhi dikh raha hai, kahin likh lo)\n`);
    console.log(`App ke rule mein:`);
    console.log(`  HMAC-SHA-256 Secret : ${secret}`);
    console.log(`  Payload mein        : "deviceId":"${deviceId}"`);
    console.log(`  Webhook URL         : https://<aapka-domain>/api/gateway/sms-webhook`);
    console.log(`App Settings mein:`);
    console.log(`  Heartbeat URL       : https://<aapka-domain>/api/gateway/heartbeat?device=${deviceId}&token=${heartbeatToken}\n`);
  } else if (cmd === "link-number" || cmd === "unlink-number") {
    const [deviceId, method, payType, ...numbers] = args;
    if (!deviceId || !method || !payType || !numbers.length) usage();
    const device = await GatewayDevice.findOne({ deviceId });
    if (!device) throw new Error("Device nahi mila");
    let ok = 0;
    for (const number of numbers) {
      try {
        const n = await findNumber(method, payType, number);
        if (cmd === "link-number") {
          // ek number sirf ek phone se
          await GatewayDevice.updateMany({ _id: { $ne: device._id } }, { $pull: { paymentNumbers: n._id } });
          await GatewayDevice.updateOne({ _id: device._id }, { $addToSet: { paymentNumbers: n._id } });
          console.log(`OK    ${method}/${payType} ${number}  ->  "${deviceId}" (auto-verify chalu)`);
        } else {
          await GatewayDevice.updateOne({ _id: device._id }, { $pull: { paymentNumbers: n._id } });
          console.log(`OK    ${method}/${payType} ${number}  ->  manual (admin review)`);
        }
        ok++;
      } catch (e) {
        console.log(`SKIP  ${method}/${payType} ${number}  ->  ${e.message}`);
      }
    }
    console.log(`\n${ok}/${numbers.length} number ho gaye.`);
  } else if (cmd === "unlinked") {
    const devices = await GatewayDevice.find({}).select("paymentNumbers").lean();
    const linked = new Set(devices.flatMap((d) => (d.paymentNumbers || []).map(String)));
    const rows = await PaymentNumber.find({ method: { $in: cfg.AUTO_METHODS } }).sort({ method: 1, payType: 1, number: 1 }).lean();
    const free = rows.filter((n) => !linked.has(String(n._id)));
    console.log(`bKash/Nagad ke ${rows.length} number mein se ${rows.length - free.length} phone se jude hain, ${free.length} abhi MANUAL (admin review) hain.`);
    free.forEach((n) => console.log(`   - ${n.method}/${n.payType} ${n.number}${n.isActive ? "" : "  (off)"}`));
  } else if (cmd === "list") {
    const devices = await GatewayDevice.find({}).populate("paymentNumbers", "method payType number").lean();
    if (!devices.length) console.log("Koi device nahi.");
    for (const d of devices) {
      const online = d.isActive && d.lastSeen && Date.now() - new Date(d.lastSeen).getTime() <= cfg.DEVICE_STALE_MS;
      console.log(`\n${d.deviceId} (${d.name || "-"})  ${d.isActive ? (online ? "ONLINE" : "OFFLINE") : "DISABLED"}  lastSeen: ${d.lastSeen ? new Date(d.lastSeen).toISOString() : "kabhi nahi"}`);
      (d.paymentNumbers || []).forEach((n) => console.log(`   - ${n.method}/${n.payType} ${n.number}`));
    }
  } else if (cmd === "rotate-secret") {
    const [deviceId] = args;
    if (!deviceId) usage();
    const secret = rand(32);
    const r = await GatewayDevice.updateOne({ deviceId }, { $set: { secret } });
    if (!r.matchedCount) throw new Error("Device nahi mila");
    console.log(`Naya HMAC secret (app ke rule mein badlo): ${secret}`);
  } else if (cmd === "disable" || cmd === "enable") {
    const [deviceId] = args;
    if (!deviceId) usage();
    const r = await GatewayDevice.updateOne({ deviceId }, { $set: { isActive: cmd === "enable" } });
    if (!r.matchedCount) throw new Error("Device nahi mila");
    console.log(`OK: ${deviceId} ${cmd}d`);
  } else {
    usage();
  }
  await mongoose.disconnect();
}

main().catch(async (e) => {
  console.error("Error:", e.message);
  try { await mongoose.disconnect(); } catch (_) {}
  process.exit(1);
});