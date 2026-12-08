const express = require("express");
const router = express.Router();

const {
  createProviderProfile,
} = require("../controllers/provider.controllers");

const { protect } = require("../middlewares/auth");

router.post("/profile", protect, createProviderProfile);

module.exports = router;
