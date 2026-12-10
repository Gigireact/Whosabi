const express = require("express");
const router = express.Router();

const {
  createReview,
  getProviderReviews,
} = require("../controllers/review.controllers");

const { protect } = require("../middlewares/auth");

router.post("/", protect, createReview);
router.get("/provider/:providerId", getProviderReviews);

module.exports = router;
