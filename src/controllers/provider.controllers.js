const Provider = require("../models/provider.models");

// Create provider profile
const createProviderProfile = async (req, res) => {
  try {
    const {
      businessName,
      bio,
      location,
      experience,
      skills,
      categories,
    } = req.body;

    // Check if the user already has a provider profile
    const existingProvider = await Provider.findOne({
      user: req.user._id,
    });

    if (existingProvider) {
      return res.status(409).json({
        success: false,
        message: "You already have a provider profile.",
      });
    }

    const provider = await Provider.create({
      user: req.user._id,
      businessName,
      bio,
      location,
      experience,
      skills,
      categories,
      verificationStatus: "draft",
    });

    return res.status(201).json({
      success: true,
      message: "Provider profile created successfully.",
      data: { provider },
    });
  } catch (error) {
    console.error("Create provider profile error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to create provider profile.",
    });
  }
};

module.exports = { createProviderProfile };
