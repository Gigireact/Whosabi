
const mongoose = require("mongoose");

const portfolioSchema = new mongoose.Schema(
  {
    provider: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Provider",
      required: true,
    },

    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },

    description: {
      type: String,
      trim: true,
      maxlength: 1000,
    },

    imageUrl: {
      type: String,
      required: true,
    },

    cloudinaryPublicId: {
      type: String,
      required: true,
    },

    category: {
      type: String,
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

// Index for retrieving a provider's portfolio
portfolioSchema.index({ provider: 1, createdAt: -1 });

const Portfolio = mongoose.model("Portfolio", portfolioSchema);

module.exports = Portfolio;
