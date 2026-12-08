const Provider = require("../models/provider.models");

// Create provider profile
const createProviderProfile = async (req, res) => {
  try {
    const { businessName, bio, location, experience, skills, categories } =
      req.body;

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

const getMyProviderProfile = async (req, res) => {
  try {
    const provider = await Provider.findOne({
      user: req.user._id,
    });

    if (!provider) {
      return res.status(404).json({
        success: false,
        message: "Provider profile not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Provider profile retrieved successfully.",
      data: { provider },
    });
  } catch (error) {
    console.error("Get provider profile error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve provider profile.",
    });
  }
};


const updateMyProviderProfile = async (req, res) => {
  try {
    const {
      businessName,
      bio,
      location,
      experience,
      skills,
      categories,
      isAvailable,
    } = req.body;

    const provider = await Provider.findOne({
      user: req.user._id,
    });

    if (!provider) {
      return res.status(404).json({
        success: false,
        message: "Provider profile not found.",
      });
    }

    if (businessName !== undefined) {
      provider.businessName = businessName;
    }

    if (bio !== undefined) {
      provider.bio = bio;
    }

    if (location !== undefined) {
      provider.location = {
        ...provider.location.toObject(),
        ...location,
      };
    }

    if (experience !== undefined) {
      provider.experience = experience;
    }

    if (skills !== undefined) {
      provider.skills = skills;
    }

    if (categories !== undefined) {
      provider.categories = categories;
    }

    if (isAvailable !== undefined) {
      provider.isAvailable = isAvailable;
    }

    await provider.save();

    return res.status(200).json({
      success: true,
      message: "Provider profile updated successfully.",
      data: { provider },
    });
  } catch (error) {
    console.error("Update provider profile error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to update provider profile.",
    });
  }
};


module.exports = { createProviderProfile, getMyProviderProfile, updateMyProviderProfile };
