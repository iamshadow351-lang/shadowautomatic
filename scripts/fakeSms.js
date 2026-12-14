#!/usr/bin/env node
// /backend/scripts/fakeSms.js
// PC se "phone" ki nakal: phone ka heartbeat ya bKash/Nagad jaisa SMS server ko bhejta hai,
// bilkul wahi signature ke saath jo asli app bhejta hai. Isse server + balance + website test hota hai
// (phone ka app nahi). Secret/token wahi jo `create-device` ne diye.
//
//   node scripts/fakeSms.js heartbeat --base https://bluemall.onrender.com/api --device phone1 --token <heartbeat token>
//   node scripts/fakeSms.js sms --base https://bluemall.onrender.com/api --device phone1 --secret <64 char> \
//        --method bkash --amount 100 --txid TEST000001
//
// Local test: --base http://localhost:5000/api
const crypto = require("crypto");

const [mode, ...rest] = process.argv.slice(2);
const a = {};
for (let i = 0; i < rest.length; i += 2) a[rest[i].replace(/^--/, "")] = rest[i + 1];

const need = (...keys) => {
  const miss = keys.filter((k) => !a[k]);
  if (miss.length) {
    console.error("Ye options chahiye:", miss.map((k) => "--" + k).join(" "));
    process.exit(1);
  }
};
const post = async (url, headers, body) => {
  const res = await fetch(url, { method: "POST", headers, body });
  let text = await res.text();
  console.log(`HTTP ${res.status}  ${text.slice(0, 200)}`);
  return res.status;
};

(async () => {
  if (mode === "heartbeat") {
    need("base", "device", "token");
    const url = `${a.base}/gateway/heartbeat?device=${encodeURIComponent(a.device)}&token=${encodeURIComponent(a.token)}`;
    await post(url, {}, undefined);
  } else if (mode === "sms") {
    need("base", "device", "secret", "amount", "txid");
    const method = (a.method || "bkash").toLowerCase();
    const amount = Number(a.amount).toFixed(2);
    const text =
      method === "nagad"
        ? `Money Received.\nAmount: Tk ${amount}\nSender: 01700000000\nRef: N/A\nTxnID: ${a.txid}\nBalance: Tk 1000.00\n13/12/2026 21:00`
        : `You have received Tk ${amount} from 01700000000. Ref 1. Fee Tk 0.00. Balance Tk 1,000.00. TrxID ${a.txid} at 13/12/2026 21:00`;
    const payload = {
      deviceId: a.device,
      from: method === "nagad" ? "NAGAD" : "bKash",
      text,
      receivedStamp: Date.now(),
      sim: "sim1",
      battery: 99
    };
    const raw = JSON.stringify(payload);
    const sig = crypto.createHmac("sha256", a.secret).update(raw).digest("hex");
    console.log("SMS text:\n" + text + "\n");
    await post(`${a.base}/gateway/sms-webhook`, { "Content-Type": "application/json", "X-Signature": sig }, raw);
  } else {
    console.log("Use: node scripts/fakeSms.js heartbeat|sms --base ... (upar comment dekho)");
  }
})().catch((e) => { console.error("Error:", e.message); process.exit(1); });
