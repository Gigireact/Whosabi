const express = require("express");
const router = express.Router();

const {
  generateProviderProfileDraft,
  updateProviderProfileDraft,
  approveProviderProfile,
  getApprovedProviderProfile,
} = require("../controllers/profileBuilder.controllers");

const { protect } = require("../middlewares/auth");

router.post("/generate", protect, generateProviderProfileDraft);
router.patch("/draft", protect, updateProviderProfileDraft);
router.post("/approve", protect, approveProviderProfile);
router.get("/approved", protect, getApprovedProviderProfile);

module.exports = router;