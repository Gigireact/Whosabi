const Provider = require("../models/provider.models");

// Create provider profile
const createProviderProfile = async (req, res) => {
  try {
    const { businessName, bio, location, experience, skills, categories, providerCategory } =
      req.body;


    if (!["artisan", "digital_freelancer"].includes(providerCategory)) {
      return res.status(400).json({
        success: false,
        message: "Please select either artisan or digital_freelancer.",
      });
    }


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
      providerCategory,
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
      providerCategory,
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

    if (
      req.body.providerCategory !== undefined &&
      !["artisan", "digital_freelancer"].includes(req.body.providerCategory)
    ) {
      return res.status(400).json({
        success: false,
        message: "Provider category must be artisan or digital_freelancer.",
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

    if (providerCategory !== undefined) {
      provider.providerCategory = providerCategory;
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
