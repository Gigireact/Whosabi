const express = require("express");
const router = express.Router();

const {
  createBooking,
} = require("../controllers/booking.controllers");

const { protect } = require("../middlewares/auth");

router.post("/", protect, createBooking);

module.exports = router;
