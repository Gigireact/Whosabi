
const mongoose = require("mongoose");

const bookingSchema = new mongoose.Schema(
  {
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

    service: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Service",
      required: true,
    },

    serviceSnapshot: {
      title: {
        type: String,
        required: true,
      },

      price: {
        type: Number,
        required: true,
        min: 0,
      },

      pricingType: {
        type: String,
        enum: ["fixed", "starting_from", "negotiable"],
        required: true,
      },
    },

    bookingDate: {
      type: Date,
      required: true,
    },

    description: {
      type: String,
      trim: true,
      maxlength: 1500,
    },

    agreedPrice: {
      type: Number,
      min: 0,
      default: null,
    },

    
    status: {
      type: String,
      enum: [
        "pending",
        "awaiting_client_price_confirmation",
        "accepted",
        "rejected",
        "in_progress",
        "awaiting_client_confirmation",
        "completed",
        "cancelled",
        "disputed",
      ],
      default: "pending",
    },


    cancellationReason: {
      type: String,
      trim: true,
      maxlength: 500,
    },


    disputeReason: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: null,
    },

    disputedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    disputedAt: {
      type: Date,
      default: null,
    },

    disputeStatus: {
      type: String,
      enum: ["open", "under_review", "resolved"],
      default: null,
    },

    disputeOutcome: {
      type: String,
      enum: ["client_favor", "provider_favor", "mutual_agreement"],
      default: null,
    },

    adminNotes: {
      type: String,
      trim: true,
      maxlength: 2000,
      default: null,
    },

    resolvedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    resolvedAt: {
      type: Date,
      default: null,
    },


    cancelledBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    cancelledAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

// Indexes for retrieving bookings efficiently
bookingSchema.index({ client: 1, createdAt: -1 });
bookingSchema.index({ provider: 1, status: 1 });
bookingSchema.index({ bookingDate: 1 });
bookingSchema.index({ service: 1 });

const Booking = mongoose.model("Booking", bookingSchema);

module.exports = Booking;
