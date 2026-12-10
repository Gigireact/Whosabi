const express = require("express");
const router = express.Router();

const {
  createBooking,
  getMyBookings,
  getProviderBookings,
  respondToBooking,
  confirmBookingPrice,
  cancelBooking,
  startBooking,
  markBookingCompleted,
  confirmBookingCompletion,
  raiseBookingDispute,
} = require("../controllers/booking.controllers");

const { protect } = require("../middlewares/auth");

router.post("/", protect, createBooking);

// Client views their bookings
router.get("/my-bookings", protect, getMyBookings);
router.get("/provider-bookings", protect, getProviderBookings);
router.patch("/:bookingId/respond", protect, respondToBooking);
router.patch("/:bookingId/confirm-price", protect, confirmBookingPrice);
router.patch("/:bookingId/cancel", protect, cancelBooking);
router.patch("/:bookingId/start", protect, startBooking);
router.patch("/:bookingId/complete", protect, markBookingCompleted);
router.patch( "/:bookingId/confirm-completion", protect, confirmBookingCompletion);
router.patch("/:bookingId/dispute", protect, raiseBookingDispute);

module.exports = router;
