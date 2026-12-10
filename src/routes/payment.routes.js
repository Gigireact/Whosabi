const express = require("express");
const router = express.Router();

const {
  initiateSimulatedPayment,
  confirmSimulatedPayment,
  getMyPayments,
  getProviderPayments,
} = require("../controllers/payment.controllers");

const { protect } = require("../middlewares/auth");

router.get("/my-payments", protect, getMyPayments);

router.get("/provider-payments", protect, getProviderPayments);

router.post("/:bookingId/initiate", protect, initiateSimulatedPayment);

router.patch("/:paymentId/confirm", protect, confirmSimulatedPayment);

module.exports = router;
