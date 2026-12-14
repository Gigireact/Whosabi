const crypto = require("crypto");
const Payment = require("../models/payment.models");
const PaymentLedger = require("../models/paymentLedger.models");
const Provider = require("../models/provider.models");
const {
  client: paystack,
  isTestModeConfigured,
} = require("../configs/paystack");

const releasePaymentForBooking = async (booking, actor) => {
  if (!isTestModeConfigured()) {
    return {
      released: false,
      reason: "Paystack test mode is not configured.",
    };
  }

  const payment = await Payment.findOne({
    booking: booking._id,
    paymentMethod: "paystack",
    status: "held",
  });

  if (!payment) {
    return { released: false, reason: "No held Paystack test payment found." };
  }

  const releasePendingPayment = await Payment.findOneAndUpdate(
    {
      _id: payment._id,
      status: "held",
    },
    {
      $set: {
        status: "release_pending",
        transferStatus: "pending",
        releaseError: null,
      },
    },
    { new: true }
  );

  if (!releasePendingPayment) {
    return { released: false, reason: "Payment release already processed." };
  }

  await PaymentLedger.create({
    payment: releasePendingPayment._id,
    booking: booking._id,
    event: "release_requested",
    amount: releasePendingPayment.amount,
    actor,
    reason: "Client confirmed booking completion.",
  });

  const provider = await Provider.findById(booking.provider).select(
    "user payoutAccount"
  );

  const recipientCode = provider?.payoutAccount?.recipientCode;
  const payoutStatus = provider?.payoutAccount?.status;

  if (!recipientCode || payoutStatus !== "verified") {
    releasePendingPayment.transferStatus = "failed";
    releasePendingPayment.releaseError =
      "Provider payout account is not configured.";
    await releasePendingPayment.save();

    return {
      released: false,
      reason: "Provider payout account is not configured.",
    };
  }

  const transferReference = `WS-TR-${crypto.randomUUID()}`;
  releasePendingPayment.transferReference = transferReference;
  await releasePendingPayment.save();

  try {
    const response = await paystack.post("/transfer", {
      source: "balance",
      amount: Math.round(releasePendingPayment.amount * 100),
      recipient: recipientCode,
      reason: `WhoSabi booking ${booking._id}`,
      reference: transferReference,
      currency: "NGN",
    });

    const transfer = response.data?.data;

    if (!response.data.status || !transfer) {
      throw new Error(response.data.message || "Paystack transfer failed.");
    }

    releasePendingPayment.transferReference = transferReference;
    releasePendingPayment.transferCode = transfer.transfer_code || null;
    releasePendingPayment.transferStatus =
      transfer.status === "success" ? "success" : "pending";

    if (transfer.status === "success") {
      releasePendingPayment.status = "released";
      releasePendingPayment.releasedAt = new Date();
    }

    await releasePendingPayment.save();

    if (transfer.status === "success") {
      await PaymentLedger.create({
        payment: releasePendingPayment._id,
        booking: booking._id,
        event: "payment_released",
        amount: releasePendingPayment.amount,
        actor,
        reason: "Paystack test transfer completed after client confirmation.",
        paystackReference: releasePendingPayment.paystackReference,
        metadata: {
          transferReference,
          transferCode: transfer.transfer_code,
        },
      });

      return { released: true, transferReference };
    }

    return {
      released: false,
      reason: "Paystack transfer is pending.",
      transferReference,
    };
  } catch (error) {
    releasePendingPayment.transferStatus = "failed";
    releasePendingPayment.releaseError =
      error.response?.data?.message ||
      error.message ||
      "Paystack transfer failed.";
    await releasePendingPayment.save();

    return {
      released: false,
      reason: releasePendingPayment.releaseError,
    };
  }
};

module.exports = releasePaymentForBooking;
