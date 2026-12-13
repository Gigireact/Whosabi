const mongoose = require("mongoose");
const crypto = require("crypto");

const refundSchema = new mongoose.Schema(
  {
    payment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Payment",
      required: true,
      unique: true,
    },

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
      default: () => `WS-REF-${crypto.randomUUID()}`,
    },

    reason: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500,
    },

    status: {
      type: String,
      enum: ["pending", "processed", "failed"],
      default: "pending",
    },

    refundMode: {
      type: String,
      enum: ["simulation", "paystack_test"],
      default: "simulation",
    },

    paystackRefundId: {
      type: Number,
      default: null,
    },

    processedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    processedAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: true,
  }
);

refundSchema.index({ client: 1, createdAt: -1 });
refundSchema.index({ provider: 1, createdAt: -1 });
refundSchema.index({ booking: 1 });

const Refund = mongoose.model("Refund", refundSchema);

module.exports = Refund;
