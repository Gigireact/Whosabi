const mongoose = require("mongoose");
const Refund = require("../models/refund.models");
const Booking = require("../models/booking.models");
const Payment = require("../models/payment.models");
const Provider = require("../models/provider.models");
const createNotification = require("../helpers/createNotification");

// Initiate simulated payment
const initiateSimulatedPayment = async (req, res) => {
  try {
    const { bookingId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(bookingId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid booking ID.",
      });
    }

    const booking = await Booking.findOne({
      _id: bookingId,
      client: req.user._id,
    });

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: "Booking not found.",
      });
    }

    if (booking.status !== "accepted") {
      return res.status(409).json({
        success: false,
        message: "Only accepted bookings can be paid for.",
      });
    }

    if (
      booking.agreedPrice === null ||
      booking.agreedPrice === undefined ||
      !Number.isFinite(booking.agreedPrice) ||
      booking.agreedPrice <= 0
    ) {
      return res.status(400).json({
        success: false,
        message: "This booking does not have a valid payable amount.",
      });
    }

    const successfulPayment = await Payment.findOne({
      booking: booking._id,
      status: "successful",
    });

    if (successfulPayment) {
      return res.status(409).json({
        success: false,
        message: "This booking has already been paid for.",
        data: {
          payment: successfulPayment,
        },
      });
    }

    const existingPendingPayment = await Payment.findOne({
      booking: booking._id,
      status: "pending",
    });

    if (existingPendingPayment) {
      return res.status(200).json({
        success: true,
        message: "A pending payment already exists for this booking.",
        data: {
          payment: existingPendingPayment,
        },
      });
    }

    const payment = await Payment.create({
      booking: booking._id,
      client: booking.client,
      provider: booking.provider,
      amount: booking.agreedPrice,
      currency: "NGN",
      paymentMethod: "simulated",
      paymentMode: "simulation",
      status: "pending",
    });

    return res.status(201).json({
      success: true,
      message: "Simulated payment initiated successfully.",
      data: {
        payment,
        notice: "Simulation only. No real money has been collected.",
      },
    });
  } catch (error) {
    console.error("Initiate simulated payment error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to initiate payment.",
    });
  }
};


// Confirm simulated payment
const confirmSimulatedPayment = async (req, res) => {
  try {
    const { paymentId } = req.params;
    const { outcome, failureReason } = req.body;

    if (!mongoose.Types.ObjectId.isValid(paymentId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid payment ID.",
      });
    }

    if (!["success", "failed"].includes(outcome)) {
      return res.status(400).json({
        success: false,
        message: "Outcome must be success or failed.",
      });
    }

    if (
      outcome === "failed" &&
      failureReason !== undefined &&
      (typeof failureReason !== "string" ||
        failureReason.trim().length > 500)
    ) {
      return res.status(400).json({
        success: false,
        message: "Failure reason must be a string of 500 characters or fewer.",
      });
    }

    // Only the client who owns the payment can confirm it.
    const payment = await Payment.findOne({
      _id: paymentId,
      client: req.user._id,
    });

    if (!payment) {
      return res.status(404).json({
        success: false,
        message: "Payment not found.",
      });
    }

    const newStatus =
      outcome === "success" ? "successful" : "failed";

    // Make repeated confirmation requests safe.
    if (payment.status !== "pending") {
      if (payment.status === newStatus) {
        return res.status(200).json({
          success: true,
          message: "This payment has already been confirmed with the same outcome.",
          data: {
            payment,
          },
        });
      }

      return res.status(409).json({
        success: false,
        message: "This payment has already been processed and cannot be changed.",
        data: {
          payment,
        },
      });
    }

    // Atomic update: only one request can process a pending payment.
    const updatedPayment = await Payment.findOneAndUpdate(
      {
        _id: paymentId,
        client: req.user._id,
        status: "pending",
      },
      {
        $set: {
          status: newStatus,
          paidAt:
            outcome === "success" ? new Date() : null,
          failureReason:
            outcome === "failed"
              ? failureReason?.trim() || "Simulated payment failure."
              : null,
        },
      },
      {
        new: true,
        runValidators: true,
      }
    );

    if (!updatedPayment) {
      return res.status(409).json({
        success: false,
        message: "Payment has already been processed.",
      });
    }

    if (outcome === "success") {
      const provider = await Provider.findById(
        updatedPayment.provider
      ).select("user");

      await createNotification({
        recipient: provider?.user,
        title: "Payment Recorded",
        message:
          `A simulated payment of ₦${updatedPayment.amount} has been recorded for a booking. This is not a real funds receipt.`,
        type: "payment_successful",
      });
    } else {
      await createNotification({
        recipient: req.user._id,
        title: "Payment Failed",
        message:
          "Your simulated payment was marked as failed. You can initiate another payment attempt.",
        type: "payment_failed",
      });
    }

    return res.status(200).json({
      success: true,
      message:
        outcome === "success"
          ? "Simulated payment marked as successful."
          : "Simulated payment marked as failed.",
      data: {
        payment: updatedPayment,
        notice: "Simulation only. No real money has moved.",
      },
    });
  } catch (error) {
    console.error("Confirm simulated payment error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to confirm payment.",
    });
  }
};


// Get client's payment history
const getMyPayments = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(
      50,
      Math.max(1, parseInt(req.query.limit, 10) || 20)
    );

    const { status } = req.query;

    const allowedStatuses = [
      "pending",
      "successful",
      "failed",
      "refunded",
    ];

    if (status && !allowedStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid payment status filter.",
      });
    }

    const filter = {
      client: req.user._id,
    };

    if (status) {
      filter.status = status;
    }

    const [payments, total] = await Promise.all([
      Payment.find(filter)
        .populate({
          path: "booking",
          select: "bookingDate status serviceSnapshot",
        })
        .populate({
          path: "provider",
          select: "businessName",
          populate: {
            path: "user",
            select: "firstName lastName",
          },
        })
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),

      Payment.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      message: "Payment history retrieved successfully.",
      data: {
        payments,
        pagination: {
          total,
          page,
          limit,
          totalPages: Math.ceil(total / limit),
        },
      },
    });
  } catch (error) {
    console.error("Get client payments error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve payment history.",
    });
  }
};


// Get provider's payment history
const getProviderPayments = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(
      50,
      Math.max(1, parseInt(req.query.limit, 10) || 20)
    );

    const { status } = req.query;

    const allowedStatuses = [
      "pending",
      "successful",
      "failed",
      "refunded",
    ];

    if (status && !allowedStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid payment status filter.",
      });
    }

    const provider = await Provider.findOne({
      user: req.user._id,
    });

    if (!provider) {
      return res.status(404).json({
        success: false,
        message: "Provider profile not found.",
      });
    }

    const filter = {
      provider: provider._id,
    };

    if (status) {
      filter.status = status;
    }

    const [payments, total] = await Promise.all([
      Payment.find(filter)
        .populate({
          path: "booking",
          select: "bookingDate status serviceSnapshot",
        })
        .populate({
          path: "client",
          select: "firstName lastName",
        })
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),

      Payment.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      message: "Provider payment history retrieved successfully.",
      data: {
        payments,
        pagination: {
          total,
          page,
          limit,
          totalPages: Math.ceil(total / limit),
        },
      },
    });
  } catch (error) {
    console.error("Get provider payments error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve provider payment history.",
    });
  }
};


const getProviderEarningsSummary = async (req, res) => {
  try {
    const provider = await Provider.findOne({
      user: req.user._id,
    });

    if (!provider) {
      return res.status(404).json({
        success: false,
        message: "Provider profile not found.",
      });
    }

    const [paymentSummary, refundSummary] = await Promise.all([
      Payment.aggregate([
        {
          $match: {
            provider: provider._id,
            paymentMode: "simulation",
            status: { $in: ["successful", "refunded"] },
          },
        },
        {
          $group: {
            _id: "$status",
            totalAmount: { $sum: "$amount" },
            count: { $sum: 1 },
          },
        },
      ]),

      Refund.aggregate([
        {
          $match: {
            provider: provider._id,
            refundMode: "simulation",
          },
        },
        {
          $group: {
            _id: null,
            totalAmount: { $sum: "$amount" },
            count: { $sum: 1 },
          },
        },
      ]),
    ]);

    const successfulPayments = paymentSummary.find(
      (item) => item._id === "successful"
    );

    const refundedPayments = paymentSummary.find(
      (item) => item._id === "refunded"
    );

    const grossPayments =
      (successfulPayments?.totalAmount || 0) +
      (refundedPayments?.totalAmount || 0);

    const totalRefunded = refundSummary[0]?.totalAmount || 0;

    const netAfterRefunds = grossPayments - totalRefunded;

    return res.status(200).json({
      success: true,
      message: "Provider earnings summary retrieved successfully.",
      earnings: {
        currency: "NGN",
        grossPayments: Number(grossPayments.toFixed(2)),
        totalRefunded: Number(totalRefunded.toFixed(2)),
        netAfterRefunds: Number(netAfterRefunds.toFixed(2)),
        successfulPaymentCount: successfulPayments?.count || 0,
        refundedPaymentCount: refundedPayments?.count || 0,
        paymentMode: "simulation",
        withdrawableBalance: 0,
      },
      notice:
        "These figures represent simulated transactions only. No real funds have been received or are available for withdrawal.",
    });
  } catch (error) {
    console.error("Get provider earnings summary error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve earnings summary.",
    });
  }
};


module.exports = {
  initiateSimulatedPayment,
  confirmSimulatedPayment,
  getMyPayments,
  getProviderPayments,
  getProviderEarningsSummary,
};
