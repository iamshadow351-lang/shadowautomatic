// TEST STUB: asli authMiddleware nahi. Header x-test-user se req.user.id set karta hai.
module.exports = (req, res, next) => {
  const id = req.get("x-test-user");
  if (!id) return res.status(401).json({ success: false });
  req.user = { id };
  next();
};
