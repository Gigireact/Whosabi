const mongoose = require("mongoose");
const Review = require("../models/review.models");
const Booking = require("../models/booking.models");
const Provider = require("../models/provider.models");
const createNotification = require("../helpers/createNotification");

// POST /api/v1/reviews
const createReview = async (req, res) => {
  try {
    const { bookingId, rating, comment } = req.body;

    if (!mongoose.Types.ObjectId.isValid(bookingId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid booking ID.",
      });
    }

    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return res.status(400).json({
        success: false,
        message: "Rating must be a whole number between 1 and 5.",
      });
    }

    if (comment && (typeof comment !== "string" || comment.trim().length > 1000)) {
      return res.status(400).json({
        success: false,
        message: "Comment must be a string of no more than 1000 characters.",
      });
    }

    const booking = await Booking.findById(bookingId);


    if (!booking) {
      return res.status(404).json({
        success: false,
        message: "Booking not found.",
      });
    }

    if (booking.client.toString() !== req.user._id.toString()) {
      return res.status(403).json({
        success: false,
        message: "Only the client who made this booking can review it.",
      });
    }

    if (booking.status !== "completed") {
      return res.status(400).json({
        success: false,
        message: "You can only review a successfully completed booking.",
      });
    }

    const existingReview = await Review.findOne({
      booking: booking._id,
    });

    if (existingReview) {
      return res.status(409).json({
        success: false,
        message: "You have already reviewed this booking.",
      });
    }

    const review = await Review.create({
      booking: booking._id,
      client: req.user._id,
      provider: booking.provider,
      rating,
      comment: comment?.trim() || "",
    });

    // Recalculate the provider's average rating
    const ratingStats = await Review.aggregate([
      {
        $match: {
          provider: booking.provider,
        },
      },
      {
        $group: {
          _id: "$provider",
          averageRating: { $avg: "$rating" },
          totalReviews: { $sum: 1 },
        },
      },
    ]);

    if (ratingStats.length > 0) {
      await Provider.findByIdAndUpdate(booking.provider, {
        averageRating: Number(ratingStats[0].averageRating.toFixed(2)),
        totalReviews: ratingStats[0].totalReviews,
      });
    }

    // Notify the provider about the new review
    await createNotification({
      recipient: booking.provider
        ? (await Provider.findById(booking.provider).select("user"))?.user
        : null,
      title: "New Review Received",
      message: `A client has left you a ${rating}-star review.`,
      type: "review_received",
    });

    return res.status(201).json({
      success: true,
      message: "Review submitted successfully.",
      review,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "You have already reviewed this booking.",
      });
    }

    console.error("Create review error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to submit review.",
    });
  }
};


const getProviderReviews = async (req, res) => {
  try {
    const { providerId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(providerId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid provider ID.",
      });
    }

    const provider = await Provider.findById(providerId);

    if (!provider) {
      return res.status(404).json({
        success: false,
        message: "Provider not found.",
      });
    }

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(
      50,
      Math.max(1, parseInt(req.query.limit, 10) || 10)
    );

    const [reviews, total] = await Promise.all([
      Review.find({ provider: providerId })
        .populate("client", "firstName lastName profileImage")
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),

      Review.countDocuments({ provider: providerId }),
    ]);

    return res.status(200).json({
      success: true,
      reviews,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
      ratingSummary: {
        averageRating: provider.averageRating,
        totalReviews: provider.totalReviews,
      },
    });
  } catch (error) {
    console.error("Get provider reviews error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve provider reviews.",
    });
  }
};


module.exports = {
  createReview,
  getProviderReviews,
};
