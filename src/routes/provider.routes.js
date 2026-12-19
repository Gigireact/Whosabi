const express = require("express");
const router = express.Router();

const {
  createProviderProfile,
  getMyProviderProfile,
  updateMyProviderProfile,
  getPaystackBanks,
  setupPayoutAccount,
  getDemoProviders
} = require("../controllers/provider.controllers");

const { protect } = require("../middlewares/auth");

router.post("/profile", protect, createProviderProfile);
router.get("/profile", protect, getMyProviderProfile);
router.patch("/profile", protect, updateMyProviderProfile);
router.get("/payout/banks", protect, getPaystackBanks);
router.post("/payout/account", protect, setupPayoutAccount);
router.get("/demo", getDemoProviders);

module.exports = router;