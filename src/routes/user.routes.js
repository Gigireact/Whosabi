const express = require("express");
const router = express.Router();

const { getMe } = require("../controllers/user.controllers");
const { protect } = require("../middlewares/auth");

// Get logged-in user's profile
router.get("/me", protect, getMe);

module.exports = router;
