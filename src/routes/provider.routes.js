const express = require("express");
const router = express.Router();

const {
  createProviderProfile,
  getMyProviderProfile,
  updateMyProviderProfile,
} = require("../controllers/provider.controllers");

const { protect } = require("../middlewares/auth");

router.post("/profile", protect, createProviderProfile);
router.get("/profile", protect, getMyProviderProfile);
router.patch("/profile", protect, updateMyProviderProfile);

module.exports = router;