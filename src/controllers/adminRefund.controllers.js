const mongoose = require("mongoose");

const Payment = require("../models/payment.models");
const Booking = require("../models/booking.models");
const Refund = require("../models/refund.models");
const PaymentLedger = require("../models/paymentLedger.models");
const createNotification = require("../helpers/createNotification");
const {
  client: paystack,
  isTestModeConfigured,
} = require("../configs/paystack");

const processSimulatedRefund = async (req, res) => {
  let session;

  try {
    const { paymentId } = req.params;
    const { reason } = req.body;

    if (!mongoose.Types.ObjectId.isValid(paymentId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid payment ID.",
      });
    }

    if (
      typeof reason !== "string" ||
      reason.trim().length < 5 ||
      reason.trim().length > 500
    ) {
      return res.status(400).json({
        success: false,
        message: "Refund reason must be between 5 and 500 characters.",
      });
    }

    session = await mongoose.startSession();

    let processedRefund = null;

    await session.withTransaction(async () => {
      // Only successfully paid simulated transactions can be refunded here.
      const payment = await Payment.findOne({
        _id: paymentId,
        status: "successful",
        paymentMode: "simulation",
      }).session(session);

      if (!payment) {
        const existingPayment = await Payment.findById(paymentId)
          .session(session);

        if (!existingPayment) {
          const error = new Error("Payment not found.");
          error.statusCode = 404;
          throw error;
        }

        if (existingPayment.status === "refunded") {
          const error = new Error("This payment has already been refunded.");
          error.statusCode = 409;
          throw error;
        }

        if (existingPayment.paymentMode !== "simulation") {
          const error = new Error(
            "This endpoint only processes simulated payments."
          );
          error.statusCode = 400;
          throw error;
        }

        const error = new Error(
          "Only successful payments can be refunded."
        );
        error.statusCode = 409;
        throw error;
      }

      const booking = await Booking.findById(payment.booking)
        .session(session);

      if (!booking) {
        const error = new Error("Associated booking not found.");
        error.statusCode = 404;
        throw error;
      }

      // A cancelled booking is eligible for admin refund review.
      const isCancelled = booking.status === "cancelled";

      // A disputed booking is eligible only after a decision in the client's favour.
      const disputeResolvedForClient =
        booking.status === "disputed" &&
        booking.disputeStatus === "resolved" &&
        booking.disputeOutcome === "client_favor";

      if (!isCancelled && !disputeResolvedForClient) {
        const error = new Error(
          "This booking is not eligible for a refund."
        );
        error.statusCode = 409;
        throw error;
      }

      const existingRefund = await Refund.findOne({
        payment: payment._id,
      }).session(session);

      if (existingRefund) {
        const error = new Error(
          "A refund record already exists for this payment."
        );
        error.statusCode = 409;
        throw error;
      }

      const refundData = {
        payment: payment._id,
        booking: booking._id,
        client: payment.client,
        provider: payment.provider,
        amount: payment.amount,
        currency: payment.currency,
        reason: reason.trim(),
        refundMode: "simulation",
        status: "processed",
        processedBy: req.user._id,
        processedAt: new Date(),
      };

      const [createdRefund] = await Refund.create(
        [refundData],
        { session }
      );

      // Change the payment only if it is still successful.
      const updatedPayment = await Payment.findOneAndUpdate(
        {
          _id: payment._id,
          status: "successful",
        },
        {
          $set: {
            status: "refunded",
          },
        },
        {
          new: true,
          runValidators: true,
          session,
        }
      );

      if (!updatedPayment) {
        const error = new Error(
          "Payment could not be updated. Please retry."
        );
        error.statusCode = 409;
        throw error;
      }

      processedRefund = createdRefund;
    });

    // Notify the client after the transaction commits.
    await createNotification({
      recipient: processedRefund.client,
      title: "Refund Processed",
      message:
        `A simulated refund of ₦${processedRefund.amount} has been recorded for your booking. No real money was transferred.`,
      type: "refund_processed",
    });

    return res.status(201).json({
      success: true,
      message: "Simulated refund processed successfully.",
      data: {
        refund: processedRefund,
        notice: "Simulation only. No real money has been transferred.",
      },
    });
  } catch (error) {
    console.error("Process simulated refund error:", error);

    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }

    if (error.code === 11000 || error.code === 112) {
      return res.status(409).json({
        success: false,
        message: "This payment may already have a refund. Please check its status.",
      });
    }

    return res.status(500).json({
      success: false,
      message: "Unable to process simulated refund.",
    });
  } finally {
    if (session) {
      await session.endSession();
    }
  }
};

const processPaystackRefund = async (req, res) => {
  try {
    const { paymentId } = req.params;
    const { reason } = req.body;

    if (!mongoose.Types.ObjectId.isValid(paymentId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid payment ID.",
      });
    }

    if (
      typeof reason !== "string" ||
      reason.trim().length < 5 ||
      reason.trim().length > 500
    ) {
      return res.status(400).json({
        success: false,
        message: "Refund reason must be between 5 and 500 characters.",
      });
    }

    if (!isTestModeConfigured()) {
      return res.status(503).json({
        success: false,
        message: "Paystack test mode is not configured.",
      });
    }

    const payment = await Payment.findOne({
      _id: paymentId,
      paymentMethod: "paystack",
    });

    if (!payment) {
      return res.status(404).json({
        success: false,
        message: "Paystack test payment not found.",
      });
    }

    if (payment.status === "refunded") {
      return res.status(409).json({
        success: false,
        message: "This payment has already been refunded.",
      });
    }

    const booking = await Booking.findById(payment.booking);

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: "Associated booking not found.",
      });
    }

    const eligible =
      booking.status === "cancelled" ||
      (booking.status === "disputed" &&
        booking.disputeStatus === "resolved" &&
        booking.disputeOutcome === "client_favor");

    if (!eligible) {
      return res.status(409).json({
        success: false,
        message:
          "This booking is not eligible for a Paystack test refund.",
      });
    }

    const refundPendingPayment = await Payment.findOneAndUpdate(
      {
        _id: payment._id,
        status: "held",
      },
      {
        $set: {
          status: "refund_pending",
        },
      },
      { new: true }
    );

    if (!refundPendingPayment) {
      return res.status(409).json({
        success: false,
        message:
          "This payment is not held and cannot be refunded yet.",
      });
    }

    const refund = await Refund.create({
      payment: payment._id,
      booking: payment.booking,
      client: payment.client,
      provider: payment.provider,
      amount: payment.amount,
      currency: "NGN",
      reason: reason.trim(),
      refundMode: "paystack_test",
      status: "pending",
      processedBy: req.user._id,
      processedAt: new Date(),
    });

    await PaymentLedger.create({
      payment: payment._id,
      booking: payment.booking,
      event: "refund_requested",
      amount: payment.amount,
      actor: req.user._id,
      reason: reason.trim(),
      paystackReference: payment.paystackReference,
    });

    try {
      const response = await paystack.post("/refund", {
        transaction: payment.paystackTransactionId,
        amount: Math.round(payment.amount * 100),
        currency: "NGN",
        customer_note: reason.trim(),
        merchant_note: "WhoSabi marketplace refund",
      });

      const paystackRefund = response.data?.data;

      if (!response.data.status || !paystackRefund) {
        throw new Error(
          response.data.message || "Paystack refund failed."
        );
      }

      refund.status = "processed";
      refund.paystackRefundId = paystackRefund.id || null;
      await refund.save();

      refundPendingPayment.status = "refunded";
      refundPendingPayment.refundedAt = new Date();
      await refundPendingPayment.save();

      await PaymentLedger.create({
        payment: payment._id,
        booking: payment.booking,
        event: "payment_refunded",
        amount: payment.amount,
        actor: req.user._id,
        reason: reason.trim(),
        paystackReference: payment.paystackReference,
        metadata: {
          paystackRefundId: paystackRefund.id,
        },
      });

      await createNotification({
        recipient: payment.client,
        title: "Refund Processed",
        message:
          `A Paystack test refund of ₦${payment.amount} was recorded for your booking. No real money was returned.`,
        type: "refund_processed",
        relatedBooking: payment.booking,
      });

      return res.status(201).json({
        success: true,
        message: "Paystack refund processed successfully.",
        data: {
          refund,
          notice: "Test mode only. No real money was refunded.",
        },
      });
    } catch (error) {
      refund.status = "failed";
      await refund.save();

      refundPendingPayment.status = "held";
      await refundPendingPayment.save();

      return res.status(502).json({
        success: false,
        message:
          error.response?.data?.message ||
          error.message ||
          "Unable to process Paystack test refund.",
      });
    }
  } catch (error) {
    console.error("Process Paystack refund error:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to process Paystack test refund.",
    });
  }
};

module.exports = {
  processSimulatedRefund,
  processPaystackRefund,
};
