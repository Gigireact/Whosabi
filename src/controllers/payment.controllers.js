const mongoose = require("mongoose");
const crypto = require("crypto");
const Refund = require("../models/refund.models");
const Booking = require("../models/booking.models");
const Payment = require("../models/payment.models");
const PaymentLedger = require("../models/paymentLedger.models");
const Provider = require("../models/provider.models");
const createNotification = require("../helpers/createNotification");
const {
  client: paystack,
  isTestModeConfigured,
} = require("../configs/paystack");

// Initialize a Paystack test checkout for an accepted booking
const initiatePaystackPayment = async (req, res) => {
  try {
    const { bookingId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(bookingId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid booking ID.",
      });
    }

    if (!isTestModeConfigured()) {
      return res.status(503).json({
        success: false,
        message: "Paystack test mode is not configured.",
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

    const existingPaystackPayment = await Payment.findOne({
      booking: booking._id,
      paymentMethod: "paystack",
      status: {
        $in: ["pending", "held", "release_pending", "released"],
      },
    });

    if (existingPaystackPayment) {
      return res.status(409).json({
        success: false,
        message: "This booking already has an active Paystack payment.",
        data: {
          payment: existingPaystackPayment,
        },
      });
    }

    const reference = `WS-${crypto.randomUUID()}`;
    const payment = await Payment.create({
      booking: booking._id,
      client: booking.client,
      provider: booking.provider,
      amount: booking.agreedPrice,
      currency: "NGN",
      reference,
      paystackReference: reference,
      paymentMethod: "paystack",
      paymentMode: "test",
      status: "pending",
    });

    await PaymentLedger.create({
      payment: payment._id,
      booking: booking._id,
      event: "payment_initialized",
      amount: payment.amount,
      actor: req.user._id,
      reason: "Paystack checkout initialized.",
      paystackReference: reference,
    });

    try {
      const response = await paystack.post("/transaction/initialize", {
        email: req.user.email,
        amount: Math.round(booking.agreedPrice * 100),
        currency: "NGN",
        reference,
        callback_url: `${process.env.CLIENT_URL}/payment/callback?reference=${encodeURIComponent(reference)}`,
        metadata: {
          bookingId: booking._id.toString(),
          paymentId: payment._id.toString(),
          platform: "WhoSabi",
        },
      });

      if (!response.data.status) {
        throw new Error(response.data.message || "Paystack initialization failed.");
      }

      return res.status(201).json({
        success: true,
        message: "Paystack test checkout initialized.",
        data: {
          payment,
          authorizationUrl: response.data.data.authorization_url,
          accessCode: response.data.data.access_code,
          reference,
          notice: "Test mode only. No real money is collected or transferred.",
        },
      });
    } catch (error) {
      payment.status = "failed";
      payment.failureReason =
        error.response?.data?.message ||
        error.message ||
        "Paystack initialization failed.";
      await payment.save();

      await PaymentLedger.create({
        payment: payment._id,
        booking: booking._id,
        event: "payment_failed",
        amount: payment.amount,
        actor: req.user._id,
        reason: payment.failureReason,
        paystackReference: reference,
      });

      return res.status(502).json({
        success: false,
        message: "Unable to initialize Paystack test payment.",
        error: {
          code: "PAYSTACK_INITIALIZATION_FAILED",
        },
      });
    }
  } catch (error) {
    console.error("Initiate Paystack payment error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to initialize Paystack test payment.",
    });
  }
};

const verifyAndHoldPaystackTestPayment = async (reference, clientId = null) => {
  const paymentFilter = {
    paystackReference: reference,
    paymentMethod: "paystack",
  };

  if (clientId) {
    paymentFilter.client = clientId;
  }

  const payment = await Payment.findOne(paymentFilter);

  if (!payment) {
    return { status: "not_found" };
  }

  if (payment.status === "held") {
    return { status: "held", payment, alreadyHeld: true };
  }

  if (payment.status !== "pending") {
    return { status: "processed", payment };
  }

  const verification = await paystack.get(
    `/transaction/verify/${encodeURIComponent(reference)}`
  );
  const transaction = verification.data?.data;

  if (
    !transaction ||
    !verification.data.status ||
    transaction.status !== "success" ||
    transaction.currency !== "NGN" ||
    Math.round(payment.amount * 100) !== transaction.amount ||
    transaction.reference !== reference
  ) {
    return { status: "mismatch", payment };
  }

  const heldPayment = await Payment.findOneAndUpdate(
    {
      _id: payment._id,
      status: "pending",
    },
    {
      $set: {
        status: "held",
        paidAt: new Date(),
        paystackTransactionId: transaction.id,
        failureReason: null,
      },
    },
    {
      new: true,
      runValidators: true,
    }
  );

  if (!heldPayment) {
    return { status: "processed", payment };
  }

  await PaymentLedger.create({
    payment: heldPayment._id,
    booking: heldPayment.booking,
    event: "payment_held",
    amount: heldPayment.amount,
    reason:
      "Paystack test mode confirmed the payment; this is a simulated hold.",
    paystackReference: reference,
    metadata: {
      paystackTransactionId: transaction.id,
    },
  });

  const provider = await Provider.findById(heldPayment.provider).select("user");

  await createNotification({
    recipient: provider?.user,
    title: "Test Payment Recorded",
    message:
      "The Paystack test payment is recorded as held for the booking. No real funds are held or transferred.",
    type: "payment_successful",
    relatedBooking: heldPayment.booking,
  });

  return { status: "held", payment: heldPayment, alreadyHeld: false };
};

const verifyPaystackTestPayment = async (req, res) => {
  try {
    const { reference } = req.params;

    if (
      typeof reference !== "string" ||
      reference.length < 1 ||
      reference.length > 100
    ) {
      return res.status(400).json({
        success: false,
        message: "A valid payment reference is required.",
      });
    }

    if (!isTestModeConfigured()) {
      return res.status(503).json({
        success: false,
        message: "Paystack test mode is not configured.",
      });
    }

    const result = await verifyAndHoldPaystackTestPayment(
      reference,
      req.user._id
    );

    if (result.status === "not_found") {
      return res.status(404).json({
        success: false,
        message: "Payment not found.",
      });
    }

    if (result.status === "mismatch") {
      return res.status(409).json({
        success: false,
        message: "Paystack does not confirm this payment as successful.",
      });
    }

    if (result.status === "processed") {
      return res.status(409).json({
        success: false,
        message: "This payment is already in a final or non-payable state.",
      });
    }

    return res.status(200).json({
      success: true,
      message: result.alreadyHeld
        ? "This test payment was already verified."
        : "Paystack test payment verified and recorded as held.",
      data: {
        payment: result.payment,
        notice: "Test mode only. No real money is held or transferred.",
      },
    });
  } catch (error) {
    console.error("Verify Paystack test payment error:", error);
    return res.status(502).json({
      success: false,
      message: "Unable to verify the Paystack test payment.",
    });
  }
};

// Verify Paystack webhook events before changing escrow state
const handlePaystackWebhook = async (req, res) => {
  try {
    if (!isTestModeConfigured()) {
      return res.status(503).send("Paystack test mode is not configured.");
    }

    const signature = req.headers["x-paystack-signature"];
    const rawBody = req.rawBody;

    if (!signature || !rawBody) {
      return res.status(400).send("Invalid webhook request.");
    }

    const expectedSignature = crypto
      .createHmac("sha512", process.env.PAYSTACK_SECRET_KEY)
      .update(rawBody)
      .digest("hex");

    const signatureBuffer = Buffer.from(signature);
    const expectedBuffer = Buffer.from(expectedSignature);

    if (
      signatureBuffer.length !== expectedBuffer.length ||
      !crypto.timingSafeEqual(signatureBuffer, expectedBuffer)
    ) {
      return res.status(401).send("Invalid webhook signature.");
    }

    const event = req.body;

    if (event.event === "charge.success") {
      const reference =
        event.data?.reference || event.data?.metadata?.reference;

      if (!reference) {
        return res.status(200).send("Reference missing.");
      }

      const result = await verifyAndHoldPaystackTestPayment(reference);

      if (result.status === "not_found") {
        return res.status(200).send("Payment not found.");
      }

      if (result.status === "mismatch") {
        return res.status(200).send("Paystack test transaction mismatch.");
      }

      return res.status(200).send("Paystack test payment verified.");
    }

    if (
      event.event === "transfer.success" ||
      event.event === "transfer.failed" ||
      event.event === "transfer.reversed"
    ) {
      const transferReference =
        event.data?.reference || event.data?.transfer_code;

      if (!transferReference) {
        return res.status(200).send("Transfer reference missing.");
      }

      const payment = await Payment.findOne({
        $or: [
          { transferReference: transferReference },
          { transferCode: transferReference },
        ],
      });

      if (!payment) {
        return res.status(200).send("Transfer payment not found.");
      }

      if (event.event === "transfer.success") {
        if (payment.status === "released") {
          return res.status(200).send("Transfer already recorded.");
        }

        if (payment.status !== "released") {
          payment.status = "released";
          payment.releasedAt = new Date();
        }
        payment.transferStatus = "success";
        payment.releaseError = null;
        await payment.save();

        await PaymentLedger.create({
          payment: payment._id,
          booking: payment.booking,
          event: "payment_released",
          amount: payment.amount,
          reason: "Paystack transfer completed.",
          paystackReference: payment.paystackReference,
          metadata: {
            transferReference: payment.transferReference,
            transferCode: payment.transferCode,
          },
        });

        return res.status(200).send("Transfer recorded.");
      }

      payment.status = "held";
      payment.transferStatus = "failed";
      payment.releaseError =
        event.data?.reason ||
        event.data?.message ||
        "Paystack transfer failed.";
      await payment.save();

      await PaymentLedger.create({
        payment: payment._id,
        booking: payment.booking,
        event: "transfer_failed",
        amount: payment.amount,
        reason: payment.releaseError,
        paystackReference: payment.paystackReference,
        metadata: {
          transferReference: payment.transferReference,
          transferCode: payment.transferCode,
        },
      });

      return res.status(200).send("Transfer failure recorded.");
    }

    return res.status(200).send("Webhook received.");
  } catch (error) {
    console.error("Paystack webhook error:", error);
    return res.status(500).send("Webhook processing failed.");
  }
};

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
      "held",
      "release_pending",
      "released",
      "refund_pending",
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
      "held",
      "release_pending",
      "released",
      "refund_pending",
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
  initiatePaystackPayment,
  verifyPaystackTestPayment,
  handlePaystackWebhook,
  initiateSimulatedPayment,
  confirmSimulatedPayment,
  getMyPayments,
  getProviderPayments,
  getProviderEarningsSummary,
};
