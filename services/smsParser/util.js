'use strict';
const num = (s) => parseFloat(String(s).replace(/,/g, ''));
const clean = (t) => String(t == null ? '' : t).replace(/\s+/g, ' ').trim();
// TxID ko compare ke liye ek hi shakal mein: spaces hatao, UPPERCASE
const normalizeTxid = (t) => String(t == null ? '' : t).replace(/\s+/g, '').toUpperCase();
module.exports = { num, clean, normalizeTxid };
