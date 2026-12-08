const mongoose = require("mongoose");
const Booking = require("../models/booking.models");
const Service = require("../models/service.models");
const Provider = require("../models/provider.models");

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

module.exports = {
  createBooking,
};
