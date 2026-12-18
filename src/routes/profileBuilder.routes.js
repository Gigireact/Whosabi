const express = require("express");
const router = express.Router();

const {
  generateProviderProfileDraft,
} = require("../controllers/profileBuilder.controllers");

const { protect } = require("../middlewares/auth");

router.post("/generate", protect, generateProviderProfileDraft);

module.exports = router;