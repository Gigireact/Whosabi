const mongoose = require("mongoose");
const crypto = require("crypto");

const paymentSchema = new mongoose.Schema(
  {
    booking: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Booking",
      required: true,
    },

    client: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    provider: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Provider",
      required: true,
    },

    amount: {
      type: Number,
      required: true,
      min: 0,
    },

    currency: {
      type: String,
      default: "NGN",
      uppercase: true,
    },

    reference: {
      type: String,
      unique: true,
      required: true,
      default: () => `WS-${crypto.randomUUID()}`,
    },

    paymentMethod: {
      type: String,
      enum: ["simulated", "paystack"],
      default: "simulated",
    },

    paymentMode: {
      type: String,
      enum: ["simulation", "test"],
      default: "simulation",
    },

    status: {
      type: String,
      enum: [
        "pending",
        "successful",
        "held",
        "release_pending",
        "released",
        "refund_pending",
        "refunded",
        "failed",
      ],
      default: "pending",
    },

    paystackReference: {
      type: String,
      default: null,
      index: true,
    },

    paystackTransactionId: {
      type: Number,
      default: null,
    },

    releasedAt: {
      type: Date,
      default: null,
    },

    refundedAt: {
      type: Date,
      default: null,
    },

    transferReference: {
      type: String,
      default: null,
      index: true,
    },

    transferCode: {
      type: String,
      default: null,
    },

    transferStatus: {
      type: String,
      enum: ["not_started", "pending", "success", "failed"],
      default: "not_started",
    },

    releaseError: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: null,
    },

    paidAt: {
      type: Date,
      default: null,
    },

    failureReason: {
      type: String,
      default: null,
      trim: true,
      maxlength: 500,
    },
  },
  {
    timestamps: true,
  }
);

// Efficient transaction lookups.
paymentSchema.index({ client: 1, createdAt: -1 });
paymentSchema.index({ provider: 1, createdAt: -1 });
paymentSchema.index({ booking: 1, status: 1 });

const Payment = mongoose.model("Payment", paymentSchema);

module.exports = Payment;
