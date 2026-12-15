const mongoose = require("mongoose");

const verificationSchema = new mongoose.Schema(
  {
    provider: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Provider",
      required: true,
      unique: true,
    },

    documentType: {
      type: String,
      enum: [
        "nin",
        "international_passport",
        "drivers_license",
        "voters_card",
      ],
      required: true,
    },

    documentPublicId: {
      type: String,
      required: true,
      select: false,
    },

    resourceType: {
      type: String,
      required: true,
      select: false,
    },

    documentFormat: {
      type: String,
      required: true,
      select: false,
    },

    // OCR results
    ocrStatus: {
      type: String,
      enum: [
        "not_supported",
        "completed",
        "needs_manual_review",
        "failed",
      ],
      default: "not_supported",
      select: false,
    },

    extractedName: {
      type: String,
      default: null,
      select: false,
    },

    ocrConfidence: {
      type: Number,
      default: null,
      min: 0,
      max: 100,
      select: false,
    },

    ocrProcessedAt: {
      type: Date,
      default: null,
      select: false,
    },

    status: {
      type: String,
      enum: ["pending", "approved", "rejected"],
      default: "pending",
    },

    rejectionReason: {
      type: String,
      default: null,
    },

    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    reviewedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

const Verification = mongoose.model("Verification", verificationSchema);

module.exports = Verification;
