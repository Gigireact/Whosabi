
const mongoose = require("mongoose");

const notificationSchema = new mongoose.Schema(
  {
    recipient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },

    message: {
      type: String,
      required: true,
      trim: true,
      maxlength: 1000,
    },

    type: {
      type: String,
      enum: [
        "welcome",
        "email_verification",

        // Booking notifications
        "booking_request",
        "booking_accepted",
        "booking_rejected",
        "booking_cancelled",
        "booking_completed",
        "booking_price_proposed",
        "booking_price_accepted",
        "booking_price_declined",
        "booking_disputed",
        "dispute_resolved",

        // Provider profile notifications
        "provider_approved",
        "provider_rejected",
        "provider_verification_submitted",

        // Identity verification notifications
        "identity_verification_submitted",
        "identity_verification_approved",
        "identity_verification_rejected",

        // Reviews and payments
        "review_received",
        "payment_successful",
        "payment_failed",
        "refund_processed",

        "system",
      ],
      default: "system",
    },

    relatedBooking: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Booking",
      default: null,
    },

    isRead: {
      type: Boolean,
      default: false,
    },

    readAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

// Retrieve a user's notifications efficiently
notificationSchema.index({
  recipient: 1,
  isRead: 1,
  createdAt: -1,
});

const Notification = mongoose.model("Notification", notificationSchema);

module.exports = Notification;
