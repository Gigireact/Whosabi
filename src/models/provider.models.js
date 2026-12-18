const mongoose = require("mongoose");

const generatedServiceDescriptionSchema = new mongoose.Schema(
  {
    serviceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Service",
      required: true,
    },
    service: {
      type: String,
      required: true,
    },
    description: {
      type: String,
      required: true,
    },
  },
  { _id: false }
);

const generatedPortfolioCaptionSchema = new mongoose.Schema(
  {
    portfolioItemId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Portfolio",
      required: true,
    },
    caption: {
      type: String,
      required: true,
    },
  },
  { _id: false }
);

const aiProfileContentSchema = new mongoose.Schema(
  {
    headline: {
      type: String,
      trim: true,
    },
    summary: {
      type: String,
      trim: true,
      maxlength: 1000,
    },
    skillTags: {
      type: [String],
      default: [],
    },
    serviceDescriptions: {
      type: [generatedServiceDescriptionSchema],
      default: [],
    },
    portfolioCaptions: {
      type: [generatedPortfolioCaptionSchema],
      default: [],
    },
    generatedAt: Date,
    approvedAt: Date,
  },
  { _id: false }
);

const providerSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
    },

    businessName: {
      type: String,
      trim: true,
      required: true,
    },

    bio: {
      type: String,
      trim: true,
      maxlength: 1000,
      required: true,
    },

    location: {
      country: {
        type: String,
        default: "Nigeria",
      },
      state: {
        type: String,
        required: true,
      },
      city: {
        type: String,
        required: true,
      },
      area: {
        type: String,
        trim: true,
      },
    },

    experience: {
      type: Number,
      min: 0,
      required: true,
    },

    skills: {
      type: [String],
      default: [],
    },

    categories: {
      type: [String],
      default: [],
    },

    providerCategory: {
      type: String,
      enum: ["artisan", "digital_freelancer"],
      required: true,
      lowercase: true,
      trim: true,
    },

    verificationStatus: {
      type: String,
      enum: ["draft", "pending", "approved", "rejected", "suspended"],
      default: "draft",
    },

    identityVerificationStatus: {
      type: String,
      enum: ["not_submitted", "pending", "approved", "rejected"],
      default: "not_submitted",
    },

    verificationReason: {
      type: String,
      default: "",
    },

    isAvailable: {
      type: Boolean,
      default: true,
    },

    averageRating: {
      type: Number,
      default: 0,
      min: 0,
      max: 5,
    },

    totalReviews: {
      type: Number,
      default: 0,
      min: 0,
    },

    aiProfile: {
      draft: {
        type: aiProfileContentSchema,
        default: null,
      },

      approved: {
        type: aiProfileContentSchema,
        default: null,
      },
    },

    payoutAccount: {
      bankCode: {
        type: String,
        default: null,
        select: false,
      },
      accountNumber: {
        type: String,
        default: null,
        select: false,
      },
      accountName: {
        type: String,
        trim: true,
        default: null,
        select: false,
      },
      recipientCode: {
        type: String,
        default: null,
        select: false,
      },
      status: {
        type: String,
        enum: ["not_setup", "pending", "verified", "failed"],
        default: "not_setup",
      },
    },
  },
  {
    timestamps: true,
  }
);

providerSchema.index({
  "location.state": 1,
  "location.city": 1,
});

providerSchema.index({
  verificationStatus: 1,
});

const Provider = mongoose.model("Provider", providerSchema);

module.exports = Provider;
