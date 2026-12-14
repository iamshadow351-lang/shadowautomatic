// backend/utils/dayKey.js
//
// "Aaj ki date" ka key (YYYY-MM-DD) ek fixed timezone me.
// todayProfit isi key se reset hota hai: raat 12 baje date badalti hai,
// to naya key ban jata hai aur todayProfit 0 se shuru hota hai.
//
// Timezone .env me APP_TIMEZONE se set karo (default Asia/Dhaka).
// India ke liye: APP_TIMEZONE=Asia/Kolkata

const APP_TIMEZONE = process.env.APP_TIMEZONE || "Asia/Dhaka";

exports.getDayKey = (date = new Date()) =>
  date.toLocaleDateString("en-CA", { timeZone: APP_TIMEZONE });

// Kal ki date ka key (Yesterday profit ke liye)
exports.getYesterdayKey = () =>
  exports.getDayKey(new Date(Date.now() - 24 * 60 * 60 * 1000));