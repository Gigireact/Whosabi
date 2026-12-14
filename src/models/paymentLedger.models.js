const mongoose = require("mongoose");

const paymentLedgerSchema = new mongoose.Schema(
  {
    payment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Payment",
      required: true,
      index: true,
    },

    booking: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Booking",
      required: true,
      index: true,
    },

    event: {
      type: String,
      enum: [
        "payment_initialized",
        "payment_failed",
        "payment_held",
        "release_requested",
        "payment_released",
        "transfer_failed",
        "refund_requested",
        "payment_refunded",
      ],
      required: true,
    },

    amount: {
      type: Number,
      required: true,
      min: 0,
    },

    actor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    reason: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: null,
    },

    paystackReference: {
      type: String,
      default: null,
    },

    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: true,
  }
);

paymentLedgerSchema.index({ booking: 1, createdAt: -1 });
paymentLedgerSchema.index({ payment: 1, createdAt: -1 });

const PaymentLedger = mongoose.model("PaymentLedger", paymentLedgerSchema);

module.exports = PaymentLedger;
