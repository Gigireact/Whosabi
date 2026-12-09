const mongoose = require("mongoose");
const Portfolio = require("../models/portfolio.models");
const Provider = require("../models/provider.models");
const uploadToCloudinary = require("../helpers/uploadToCloudinary");
const cloudinary = require("../configs/cloudinary");


// Create a portfolio item
const createPortfolioItem = async (req, res) => {
  let uploadedImage = null;

  try {
    const { title, description, category } = req.body;

    if (typeof title !== "string" || !title.trim()) {
      return res.status(400).json({
        success: false,
        message: "Portfolio title is required.",
      });
    }

    if (title.trim().length > 100) {
      return res.status(400).json({
        success: false,
        message: "Title must not exceed 100 characters.",
      });
    }

    if (
      description !== undefined &&
      (typeof description !== "string" || description.trim().length > 1000)
    ) {
      return res.status(400).json({
        success: false,
        message: "Description must not exceed 1000 characters.",
      });
    }

    if (category !== undefined && typeof category !== "string") {
      return res.status(400).json({
        success: false,
        message: "Category must be a string.",
      });
    }

    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "Portfolio image is required.",
      });
    }

    const provider = await Provider.findOne({
      user: req.user._id,
    });

    if (!provider) {
      return res.status(404).json({
        success: false,
        message: "Create your provider profile first.",
      });
    }

    // Upload image to Cloudinary
    uploadedImage = await uploadToCloudinary(
      req.file.buffer,
      "whosabi/portfolios"
    );

    // Save portfolio details in MongoDB
    const portfolioItem = await Portfolio.create({
      provider: provider._id,
      title: title.trim(),
      description: description?.trim() || "",
      imageUrl: uploadedImage.url,
      cloudinaryPublicId: uploadedImage.publicId,
      category: category?.trim() || "",
    });

    return res.status(201).json({
      success: true,
      message: "Portfolio item created successfully.",
      portfolioItem,
    });
  } catch (error) {
    // If MongoDB save fails, remove the uploaded image
    if (uploadedImage?.publicId) {
      try {
        await cloudinary.uploader.destroy(uploadedImage.publicId);
      } catch (cleanupError) {
        console.error("Cloudinary cleanup error:", cleanupError.message);
      }
    }

    console.error("Create portfolio item error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to create portfolio item.",
    });
  }
};



const getMyPortfolio = async (req, res) => {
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

    const portfolioItems = await Portfolio.find({
      provider: provider._id,
    }).sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: portfolioItems.length,
      portfolioItems,
    });
  } catch (error) {
    console.error("Get my portfolio error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve portfolio items.",
    });
  }
};



const updatePortfolioItem = async (req, res) => {
  let uploadedImage = null;

  try {
    const { portfolioId } = req.params;
    const { title, description, category } = req.body;

    if (!mongoose.Types.ObjectId.isValid(portfolioId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid portfolio ID.",
      });
    }

    const updates = {};

    if (title !== undefined) {
      if (
        typeof title !== "string" ||
        !title.trim() ||
        title.trim().length > 100
      ) {
        return res.status(400).json({
          success: false,
          message: "Title is required and must not exceed 100 characters.",
        });
      }

      updates.title = title.trim();
    }

    if (description !== undefined) {
      if (
        typeof description !== "string" ||
        description.trim().length > 1000
      ) {
        return res.status(400).json({
          success: false,
          message: "Description must not exceed 1000 characters.",
        });
      }

      updates.description = description.trim();
    }

    if (category !== undefined) {
      if (typeof category !== "string") {
        return res.status(400).json({
          success: false,
          message: "Category must be a string.",
        });
      }

      updates.category = category.trim();
    }

    if (
      Object.keys(updates).length === 0 &&
      !req.file
    ) {
      return res.status(400).json({
        success: false,
        message: "Provide at least one field or a new image to update.",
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

    const portfolioItem = await Portfolio.findOne({
      _id: portfolioId,
      provider: provider._id,
    });

    if (!portfolioItem) {
      return res.status(404).json({
        success: false,
        message: "Portfolio item not found.",
      });
    }

    const oldPublicId = portfolioItem.cloudinaryPublicId;

    // Upload replacement image if one was provided
    if (req.file) {
      uploadedImage = await uploadToCloudinary(
        req.file.buffer,
        "whosabi/portfolios"
      );

      updates.imageUrl = uploadedImage.url;
      updates.cloudinaryPublicId = uploadedImage.publicId;
    }

    Object.assign(portfolioItem, updates);

    await portfolioItem.save();

    // Delete old image only after MongoDB successfully saves the replacement
    if (
      uploadedImage &&
      oldPublicId &&
      oldPublicId !== uploadedImage.publicId
    ) {
      try {
        await cloudinary.uploader.destroy(oldPublicId);
      } catch (cleanupError) {
        console.error("Old portfolio image cleanup error:", cleanupError.message);
      }
    }

    return res.status(200).json({
      success: true,
      message: "Portfolio item updated successfully.",
      portfolioItem,
    });
  } catch (error) {
    // Remove the new upload if the database update fails
    if (uploadedImage?.publicId) {
      try {
        await cloudinary.uploader.destroy(uploadedImage.publicId);
      } catch (cleanupError) {
        console.error("Cloudinary cleanup error:", cleanupError.message);
      }
    }

    console.error("Update portfolio item error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update portfolio item.",
    });
  }
};



const deletePortfolioItem = async (req, res) => {
  try {
    const { portfolioId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(portfolioId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid portfolio ID.",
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

    const portfolioItem = await Portfolio.findOneAndDelete({
      _id: portfolioId,
      provider: provider._id,
    });

    if (!portfolioItem) {
      return res.status(404).json({
        success: false,
        message: "Portfolio item not found.",
      });
    }

    // Delete the Cloudinary image if this record has one
    if (portfolioItem.cloudinaryPublicId) {
      try {
        await cloudinary.uploader.destroy(
          portfolioItem.cloudinaryPublicId
        );
      } catch (cleanupError) {
        console.error("Cloudinary deletion error:", cleanupError.message);
      }
    }

    return res.status(200).json({
      success: true,
      message: "Portfolio item deleted successfully.",
    });
  } catch (error) {
    console.error("Delete portfolio item error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to delete portfolio item.",
    });
  }
};


const getProviderPortfolio = async (req, res) => {
  try {
    const { providerId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(providerId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid provider ID.",
      });
    }

    // Only approved providers have publicly visible portfolios
    const provider = await Provider.findOne({
      _id: providerId,
      verificationStatus: "approved",
    });

    if (!provider) {
      return res.status(404).json({
        success: false,
        message: "Provider not found.",
      });
    }

    const portfolioItems = await Portfolio.find({
      provider: provider._id,
    }).sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      provider: {
        _id: provider._id,
        businessName: provider.businessName,
      },
      count: portfolioItems.length,
      portfolioItems,
    });
  } catch (error) {
    console.error("Get provider portfolio error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve provider portfolio.",
    });
  }
};


module.exports = {
  createPortfolioItem,
  getMyPortfolio,
  updatePortfolioItem,
  deletePortfolioItem,
  getProviderPortfolio,
};
