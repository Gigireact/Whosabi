const Service = require("../models/service.models");
const Provider = require("../models/provider.models");

// Escape special regex characters in user search input
const escapeRegex = (value) => {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
};

// Create a service
const createService = async (req, res) => {
  try {
    const {
      title,
      description,
      category,
      price,
      pricingType,
      estimatedDuration,
    } = req.body;

    // Find the logged-in user's provider profile
    const provider = await Provider.findOne({
      user: req.user._id,
    });

    if (!provider) {
      return res.status(404).json({
        success: false,
        message: "Create a provider profile before adding services.",
      });
    }

    if (provider.verificationStatus !== "approved") {
      return res.status(403).json({
        success: false,
        message:
          "Your provider profile must be approved before you can publish services.",
      });
    }

    // Create service under this provider
    const service = await Service.create({
      provider: provider._id,
      title,
      description,
      category,
      price,
      pricingType,
      estimatedDuration,
    });

    return res.status(201).json({
      success: true,
      message: "Service created successfully.",
      data: { service },
    });
  } catch (error) {
    console.error("Create service error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to create service.",
    });
  }
};

const getMyServices = async (req, res) => {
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

    const services = await Service.find({
      provider: provider._id,
    }).sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      message: "Your services retrieved successfully.",
      results: services.length,
      data: { services },
    });
  } catch (error) {
    console.error("Get my services error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve your services.",
    });
  }
};

const updateService = async (req, res) => {
  try {
    const {
      title,
      description,
      category,
      price,
      pricingType,
      estimatedDuration,
      isActive,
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

    if (provider.verificationStatus !== "approved") {
      return res.status(403).json({
        success: false,
        message: "Only approved providers can update their services.",
      });
    }

    const service = await Service.findOne({
      _id: req.params.serviceId,
      provider: provider._id,
    });

    if (!service) {
      return res.status(404).json({
        success: false,
        message: "Service not found.",
      });
    }

    if (title !== undefined) service.title = title;
    if (description !== undefined) service.description = description;
    if (category !== undefined) service.category = category;
    if (price !== undefined) service.price = price;
    if (pricingType !== undefined) service.pricingType = pricingType;
    if (estimatedDuration !== undefined) {
      service.estimatedDuration = estimatedDuration;
    }
    if (isActive !== undefined) service.isActive = isActive;

    await service.save();

    return res.status(200).json({
      success: true,
      message: "Service updated successfully.",
      data: { service },
    });
  } catch (error) {
    console.error("Update service error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to update service.",
    });
  }
};

const deleteService = async (req, res) => {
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

    const service = await Service.findOne({
      _id: req.params.serviceId,
      provider: provider._id,
    });

    if (!service) {
      return res.status(404).json({
        success: false,
        message: "Service not found.",
      });
    }

    if (!service.isActive) {
      return res.status(400).json({
        success: false,
        message: "This service is already inactive.",
      });
    }

    service.isActive = false;
    await service.save();

    return res.status(200).json({
      success: true,
      message: "Service deactivated successfully.",
    });
  } catch (error) {
    console.error("Delete service error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to deactivate service.",
    });
  }
};

const getPublicServices = async (req, res) => {
  try {
    const {
      category,
      providerCategory,
      search,
      state,
      city,
      page = 1,
      limit = 10,
    } = req.query;

    // Validate the provider category if supplied
    if (
      providerCategory &&
      !["artisan", "digital_freelancer"].includes(
        providerCategory.toLowerCase(),
      )
    ) {
      return res.status(400).json({
        success: false,
        message: "Provider category must be artisan or digital_freelancer.",
      });
    }

    // Find only approved providers
    const providerFilter = {
      verificationStatus: "approved",
    };

    // Filter by Artisan or Digital Freelancer
    if (providerCategory) {
      providerFilter.providerCategory = providerCategory.toLowerCase();
    }

    // Filter providers by state
    if (state) {
      providerFilter["location.state"] = new RegExp(
        `^${escapeRegex(state)}$`,
        "i",
      );
    }

    // Filter providers by city
    if (city) {
      providerFilter["location.city"] = new RegExp(
        `^${escapeRegex(city)}$`,
        "i",
      );
    }

    const providers = await Provider.find(providerFilter).select("_id");

    const providerIds = providers.map((provider) => provider._id);

    // Only return active services belonging to approved providers
    const serviceFilter = {
      provider: { $in: providerIds },
      isActive: true,
    };

    // Filter by the service's category
    if (category) {
      serviceFilter.category = new RegExp(`^${escapeRegex(category)}$`, "i");
    }

    // Search service title and description
    if (search) {
      const searchRegex = new RegExp(escapeRegex(search), "i");

      serviceFilter.$or = [
        { title: searchRegex },
        { description: searchRegex },
      ];
    }

    // Pagination
    const pageNumber = Math.max(1, parseInt(page, 10) || 1);
    const limitNumber = Math.min(50, Math.max(1, parseInt(limit, 10) || 10));

    const skip = (pageNumber - 1) * limitNumber;

    const [services, total] = await Promise.all([
      Service.find(serviceFilter)
        .populate(
          "provider",
          "businessName bio location providerCategory averageRating totalReviews aiProfile.approved",
        )
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNumber),

      Service.countDocuments(serviceFilter),
    ]);

    return res.status(200).json({
      success: true,
      message: "Services retrieved successfully.",
      results: services.length,
      pagination: {
        total,
        page: pageNumber,
        limit: limitNumber,
        totalPages: Math.ceil(total / limitNumber),
      },
      data: { services },
    });
  } catch (error) {
    console.error("Get public services error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve services.",
    });
  }
};

const getPublicService = async (req, res) => {
  try {
    const service = await Service.findOne({
      _id: req.params.serviceId,
      isActive: true,
    }).populate({
      path: "provider",
      match: { verificationStatus: "approved" },
      select:
        "businessName bio location experience skills categories providerCategory averageRating totalReviews isAvailable aiProfile.approved",
    });

    // Also handles services belonging to unapproved providers
    if (!service || !service.provider) {
      return res.status(404).json({
        success: false,
        message: "Service not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Service retrieved successfully.",
      data: { service },
    });
  } catch (error) {
    console.error("Get public service error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve service.",
    });
  }
};

module.exports = {
  createService,
  getMyServices,
  updateService,
  deleteService,
  getPublicServices,
  getPublicService,
};
