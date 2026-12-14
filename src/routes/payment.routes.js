const express = require("express");
const router = express.Router();

const {
  initiatePaystackPayment,
  verifyPaystackTestPayment,
  handlePaystackWebhook,
  initiateSimulatedPayment,
  confirmSimulatedPayment,
  getMyPayments,
  getProviderPayments,
  getProviderEarningsSummary,
} = require("../controllers/payment.controllers");

const { protect } = require("../middlewares/auth");

router.get("/my-payments", protect, getMyPayments);

router.get("/provider-payments", protect, getProviderPayments);

router.post("/paystack/initialize/:bookingId", protect, initiatePaystackPayment);

router.get("/paystack/verify/:reference", protect, verifyPaystackTestPayment);

router.post("/paystack/webhook", handlePaystackWebhook);

router.post("/:bookingId/initiate", protect, initiateSimulatedPayment);

router.patch("/:paymentId/confirm", protect, confirmSimulatedPayment);

router.get("/provider-earnings", protect, getProviderEarningsSummary);

module.exports = router;
