const mongoose = require("mongoose");
const Booking = require("../models/booking.models");
const Service = require("../models/service.models");
const Provider = require("../models/provider.models");
const User = require("../models/user.models");
const createNotification = require("../helpers/createNotification");
const releasePaymentForBooking = require("../helpers/releasePayment");

// Client creates a booking request
const createBooking = async (req, res) => {
  try {
    const { serviceId, bookingDate, description } = req.body;

    // Validate service ID
    if (!mongoose.Types.ObjectId.isValid(serviceId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid service ID.",
      });
    }

    // Find an active service
    const service = await Service.findOne({
      _id: serviceId,
      isActive: true,
    });

    if (!service) {
      return res.status(404).json({
        success: false,
        message: "Service not found or unavailable.",
      });
    }

    // Confirm that the provider is approved and available
    const provider = await Provider.findOne({
      _id: service.provider,
      verificationStatus: "approved",
      isAvailable: true,
    });

    if (!provider) {
      return res.status(404).json({
        success: false,
        message: "This provider is currently unavailable.",
      });
    }

    // Prevent providers from booking their own services
    if (provider.user.toString() === req.user._id.toString()) {
      return res.status(400).json({
        success: false,
        message: "You cannot book your own service.",
      });
    }

    // Validate booking date
    const requestedDate = new Date(bookingDate);

    if (
      !bookingDate ||
      Number.isNaN(requestedDate.getTime()) ||
      requestedDate <= new Date()
    ) {
      return res.status(400).json({
        success: false,
        message: "Please provide a valid future booking date.",
      });
    }

    // Create booking request
    const booking = await Booking.create({
      client: req.user._id,
      provider: provider._id,
      service: service._id,
      serviceSnapshot: {
        title: service.title,
        price: service.price,
        pricingType: service.pricingType,
      },
      bookingDate: requestedDate,
      description,
    });

    await createNotification({
      recipient: provider.user,
      title: "New Booking Request",
      message: `${req.user.firstName} ${req.user.lastName} has requested your service.`,
      type: "booking_request",
      relatedBooking: booking._id,
    });

    return res.status(201).json({
      success: true,
      message: "Booking request submitted successfully.",
      data: { booking },
    });
  } catch (error) {
    console.error("Create booking error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to create booking.",
    });
  }
};

// Get all bookings made by the logged-in client
const getMyBookings = async (req, res) => {
  try {
    const bookings = await Booking.find({
      client: req.user._id,
    })
      .populate("service", "title description category price pricingType")
      .populate("provider", "businessName bio location verificationStatus")
      .sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      message: "Your bookings retrieved successfully.",
      results: bookings.length,
      data: { bookings },
    });
  } catch (error) {
    console.error("Get my bookings error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve your bookings.",
    });
  }
};

const getProviderBookings = async (req, res) => {
  try {
    // Find the provider profile belonging to the logged-in user
    const provider = await Provider.findOne({
      user: req.user._id,
    });

    if (!provider) {
      return res.status(404).json({
        success: false,
        message: "Provider profile not found.",
      });
    }

    // Retrieve bookings belonging to this provider
    const bookings = await Booking.find({
      provider: provider._id,
    })
      .populate("client", "firstName lastName email phone")
      .populate("service", "title description category price pricingType")
      .sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      message: "Provider bookings retrieved successfully.",
      results: bookings.length,
      data: { bookings },
    });
  } catch (error) {
    console.error("Get provider bookings error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve provider bookings.",
    });
  }
};

const respondToBooking = async (req, res) => {
  try {
    const { bookingId } = req.params;
    const { action, agreedPrice } = req.body;

    if (!mongoose.Types.ObjectId.isValid(bookingId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid booking ID.",
      });
    }

    if (!["accepted", "rejected"].includes(action)) {
      return res.status(400).json({
        success: false,
        message: "Action must be accepted or rejected.",
      });
    }

    const provider = await Provider.findOne({
      user: req.user._id,
    });

    if (!provider) {
      return res.status(404).json({
        success: false,
        message: "Provider profile not found.",
      });
    }

    const booking = await Booking.findOne({
      _id: bookingId,
      provider: provider._id,
    });

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: "Booking not found.",
      });
    }

    if (booking.status !== "pending") {
      return res.status(409).json({
        success: false,
        message: "This booking has already been processed.",
      });
    }

    let notificationTitle;
    let notificationMessage;
    let notificationType;
    let responseMessage;

    if (action === "rejected") {
      booking.status = "rejected";

      notificationTitle = "Booking Rejected";
      notificationMessage =
        "Your service provider has rejected your booking request.";
      notificationType = "booking_rejected";
      responseMessage = "Booking rejected successfully.";
    } else {
      const { pricingType, price } = booking.serviceSnapshot;

      if (pricingType === "fixed") {
        // Fixed-price services can be accepted immediately.
        booking.agreedPrice = price;
        booking.status = "accepted";

        notificationTitle = "Booking Accepted";
        notificationMessage = `Your booking has been accepted at the listed price of ₦${price}.`;
        notificationType = "booking_accepted";
        responseMessage = "Booking accepted successfully.";
      } else {
        // Variable-price services require client approval.
        if (
          agreedPrice === undefined ||
          agreedPrice === null ||
          agreedPrice === "" ||
          !Number.isFinite(Number(agreedPrice)) ||
          Number(agreedPrice) < 0
        ) {
          return res.status(400).json({
            success: false,
            message: "Please provide a valid proposed price.",
          });
        }

        const finalPrice = Number(agreedPrice);

        if (pricingType === "starting_from" && finalPrice < price) {
          return res.status(400).json({
            success: false,
            message: `Proposed price cannot be below the starting price of ₦${price}.`,
          });
        }

        booking.agreedPrice = finalPrice;
        booking.status = "awaiting_client_price_confirmation";

        notificationTitle = "Price Proposal Received";
        notificationMessage = `Your service provider has proposed ₦${finalPrice} for this booking. Please review and approve or decline the proposed price before work can begin.`;
        notificationType = "booking_price_proposed";
        responseMessage =
          "Price proposed successfully. Awaiting client approval.";
      }
    }

    await booking.save();

    // Notify the client about the provider's response.
    await createNotification({
      recipient: booking.client,
      title: notificationTitle,
      message: notificationMessage,
      type: notificationType,
      relatedBooking: booking._id,
    });

    return res.status(200).json({
      success: true,
      message: responseMessage,
      data: { booking },
    });
  } catch (error) {
    console.error("Respond to booking error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to process booking response.",
    });
  }
};

const confirmBookingPrice = async (req, res) => {
  try {
    const { bookingId } = req.params;
    const { action } = req.body;

    if (!mongoose.Types.ObjectId.isValid(bookingId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid booking ID.",
      });
    }

    if (!["accepted", "rejected"].includes(action)) {
      return res.status(400).json({
        success: false,
        message: "Action must be accepted or rejected.",
      });
    }

    // Only the client who created the booking can respond.
    const booking = await Booking.findOne({
      _id: bookingId,
      client: req.user._id,
    });

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: "Booking not found.",
      });
    }

    if (booking.status !== "awaiting_client_price_confirmation") {
      return res.status(409).json({
        success: false,
        message: "This booking is not awaiting price confirmation.",
      });
    }

    let notificationTitle;
    let notificationMessage;
    let notificationType;
    let responseMessage;

    if (action === "accepted") {
      booking.status = "accepted";

      notificationTitle = "Proposed Price Accepted";
      notificationMessage =
        "The client has accepted your proposed price. You can now start the work.";
      notificationType = "booking_price_accepted";
      responseMessage = "Proposed price accepted successfully.";
    } else {
      booking.status = "cancelled";
      booking.cancellationReason = "Client declined the proposed price.";
      booking.cancelledBy = req.user._id;
      booking.cancelledAt = new Date();

      notificationTitle = "Proposed Price Declined";
      notificationMessage =
        "The client has declined your proposed price. This booking has been cancelled.";
      notificationType = "booking_price_declined";
      responseMessage = "Proposed price declined. Booking cancelled.";
    }

    await booking.save();

    // Notify the provider.
    const provider = await Provider.findById(booking.provider).select("user");

    await createNotification({
      recipient: provider?.user,
      title: notificationTitle,
      message: notificationMessage,
      type: notificationType,
      relatedBooking: booking._id,
    });

    return res.status(200).json({
      success: true,
      message: responseMessage,
      data: { booking },
    });
  } catch (error) {
    console.error("Confirm booking price error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to process price confirmation.",
    });
  }
};

const cancelBooking = async (req, res) => {
  try {
    const { bookingId } = req.params;
    const { reason } = req.body;

    if (!mongoose.Types.ObjectId.isValid(bookingId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid booking ID.",
      });
    }

    if (!reason || typeof reason !== "string" || !reason.trim()) {
      return res.status(400).json({
        success: false,
        message: "Please provide a cancellation reason.",
      });
    }

    if (reason.trim().length > 500) {
      return res.status(400).json({
        success: false,
        message: "Cancellation reason cannot exceed 500 characters.",
      });
    }

    const booking = await Booking.findById(bookingId);

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: "Booking not found.",
      });
    }

    // Check whether the logged-in user is the client
    const isClient = booking.client.toString() === req.user._id.toString();

    // Check whether the logged-in user owns the provider profile
    const provider = await Provider.findOne({
      user: req.user._id,
    });

    const isProvider =
      provider && booking.provider.toString() === provider._id.toString();

    if (!isClient && !isProvider) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to cancel this booking.",
      });
    }

    // Only pending or accepted bookings can be cancelled
    if (
      !["pending", "awaiting_client_price_confirmation", "accepted"].includes(
        booking.status,
      )
    ) {
      return res.status(409).json({
        success: false,
        message: "This booking can no longer be cancelled directly.",
      });
    }

    booking.status = "cancelled";
    booking.cancellationReason = reason.trim();
    booking.cancelledBy = req.user._id;
    booking.cancelledAt = new Date();

    await booking.save();

    // Notify the other party about the cancellations
    const recipient = isClient
      ? await Provider.findById(booking.provider).select("user")
      : await User.findById(booking.client).select("_id");

    await createNotification({
      recipient: isClient ? recipient?.user : recipient?._id,
      title: "Booking Cancelled",
      message: isClient
        ? "A client has cancelled a booking request."
        : "Your service provider has cancelled your booking.",
      type: "booking_cancelled",
      relatedBooking: booking._id,
    });

    return res.status(200).json({
      success: true,
      message: "Booking cancelled successfully.",
      data: { booking },
    });
  } catch (error) {
    console.error("Cancel booking error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to cancel booking.",
    });
  }
};

const startBooking = async (req, res) => {
  try {
    const { bookingId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(bookingId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid booking ID.",
      });
    }

    // Find the provider profile
    const provider = await Provider.findOne({
      user: req.user._id,
    });

    if (!provider) {
      return res.status(404).json({
        success: false,
        message: "Provider profile not found.",
      });
    }

    // Find booking belonging to this provider
    const booking = await Booking.findOne({
      _id: bookingId,
      provider: provider._id,
    });

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: "Booking not found.",
      });
    }

    // Only accepted bookings can be started
    if (booking.status !== "accepted") {
      return res.status(409).json({
        success: false,
        message: "Only accepted bookings can be started.",
      });
    }

    booking.status = "in_progress";

    await booking.save();

    return res.status(200).json({
      success: true,
      message: "Work has started successfully.",
      data: { booking },
    });
  } catch (error) {
    console.error("Start booking error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to start booking.",
    });
  }
};

const markBookingCompleted = async (req, res) => {
  try {
    const { bookingId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(bookingId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid booking ID.",
      });
    }

    // Find provider profile
    const provider = await Provider.findOne({
      user: req.user._id,
    });

    if (!provider) {
      return res.status(404).json({
        success: false,
        message: "Provider profile not found.",
      });
    }

    // Find booking belonging to this provider
    const booking = await Booking.findOne({
      _id: bookingId,
      provider: provider._id,
    });

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: "Booking not found.",
      });
    }

    // Only work in progress can be marked as completed
    if (booking.status !== "in_progress") {
      return res.status(409).json({
        success: false,
        message: "Only bookings in progress can be marked as completed.",
      });
    }

    // Await client confirmation
    booking.status = "awaiting_client_confirmation";

    await booking.save();

    // Notify the client that the work is awaiting confirmation
    await createNotification({
      recipient: booking.client,
      title: "Work Completed - Confirmation Required",
      message:
        "Your service provider has marked the work as completed. Please review the work and confirm completion or raise a dispute.",
      type: "booking_completed",
      relatedBooking: booking._id,
    });

    return res.status(200).json({
      success: true,
      message: "Work marked as completed. Awaiting client confirmation.",
      data: { booking },
    });
  } catch (error) {
    console.error("Mark booking completed error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to mark booking as completed.",
    });
  }
};

const confirmBookingCompletion = async (req, res) => {
  try {
    const { bookingId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(bookingId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid booking ID.",
      });
    }

    // Find the booking belonging to the logged-in client
    const booking = await Booking.findOne({
      _id: bookingId,
      client: req.user._id,
    });

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: "Booking not found.",
      });
    }

    // Only bookings awaiting confirmation can be confirmed
    if (booking.status !== "awaiting_client_confirmation") {
      return res.status(409).json({
        success: false,
        message: "This booking is not awaiting your confirmation.",
      });
    }

    booking.status = "completed";

    await booking.save();

    let payoutResult;

    try {
      payoutResult = await releasePaymentForBooking(
        booking,
        req.user._id
      );
    } catch (releaseError) {
      console.error("Paystack test transfer error:", releaseError);
      payoutResult = {
        released: false,
        reason: "Release will be retried.",
      };
    }

    // Notify the provider that the client confirmed completion
    const provider = await Provider.findById(booking.provider).select("user");

    await createNotification({
      recipient: provider?.user,
      title: "Booking Completed",
      message:
        "The client has confirmed that your work is completed successfully.",
      type: "booking_completed",
      relatedBooking: booking._id,
    });

    return res.status(200).json({
      success: true,
      message: "Booking completion confirmed successfully.",
      data: {
        booking,
        payout: payoutResult,
      },
    });
  } catch (error) {
    console.error("Confirm booking completion error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to confirm booking completion.",
    });
  }
};

const raiseBookingDispute = async (req, res) => {
  try {
    const { bookingId } = req.params;
    const { reason } = req.body;

    if (!mongoose.Types.ObjectId.isValid(bookingId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid booking ID.",
      });
    }

    if (typeof reason !== "string" || !reason.trim()) {
      return res.status(400).json({
        success: false,
        message: "Please provide a dispute reason.",
      });
    }

    if (reason.trim().length > 1000) {
      return res.status(400).json({
        success: false,
        message: "Dispute reason cannot exceed 1000 characters.",
      });
    }

    // Only the client who created the booking can raise a dispute
    const booking = await Booking.findOne({
      _id: bookingId,
      client: req.user._id,
    });

    if (!booking) {
      return res.status(404).json({
        success: false,
        message: "Booking not found.",
      });
    }

    // Only bookings awaiting client confirmation can be disputed
    if (booking.status !== "awaiting_client_confirmation") {
      return res.status(409).json({
        success: false,
        message: "This booking cannot be disputed at this stage.",
      });
    }

    booking.status = "disputed";
    booking.disputeReason = reason.trim();
    booking.disputedBy = req.user._id;
    booking.disputedAt = new Date();

    await booking.save();

    // Notify the provider about the dispute
    const provider = await Provider.findById(booking.provider).select("user");

    await createNotification({
      recipient: provider?.user,
      title: "Booking Disputed",
      message:
        "The client has raised a dispute regarding this booking. Please check your booking details.",
      type: "booking_disputed",
      relatedBooking: booking._id,
    });

    return res.status(200).json({
      success: true,
      message: "Dispute submitted successfully. Awaiting admin review.",
      data: { booking },
    });
  } catch (error) {
    console.error("Raise booking dispute error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to submit booking dispute.",
    });
  }
};

module.exports = {
  createBooking,
  getMyBookings,
  getProviderBookings,
  respondToBooking,
  confirmBookingPrice,
  cancelBooking,
  startBooking,
  markBookingCompleted,
  confirmBookingCompletion,
  raiseBookingDispute,
};
