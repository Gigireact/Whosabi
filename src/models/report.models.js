const mongoose = require("mongoose");

const reportSchema = new mongoose.Schema(
  {
    reporter: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    targetModel: {
      type: String,
      enum: ["Provider", "Service", "Portfolio"],
      required: true,
    },

    target: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      refPath: "targetModel",
    },

    reason: {
      type: String,
      enum: [
        "scam",
        "fraud",
        "inappropriate_content",
        "harassment",
        "misleading_information",
        "other",
      ],
      required: true,
    },

    description: {
      type: String,
      trim: true,
      required: true,
      maxlength: 1000,
    },

    status: {
      type: String,
      enum: ["pending", "under_review", "resolved", "dismissed"],
      default: "pending",
    },

    adminNotes: {
      type: String,
      trim: true,
      maxlength: 2000,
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

reportSchema.index({ status: 1, createdAt: -1 });
reportSchema.index({ reporter: 1, createdAt: -1 });
reportSchema.index({ targetModel: 1, target: 1 });

module.exports = mongoose.model("Report", reportSchema);
