const Service = require("../models/service.models");
const Provider = require("../models/provider.models");
const demoProviders = require("../data/demoProviders");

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
      area,
      page = 1,
      limit = 10,
    } = req.query;

    // Validate provider category
    if (
      providerCategory &&
      !["artisan", "digital_freelancer"].includes(
        providerCategory.toLowerCase()
      )
    ) {
      return res.status(400).json({
        success: false,
        message: "Provider category must be artisan or digital_freelancer.",
      });
    }

    // Validate and prepare pagination
    const pageNumber = Math.max(1, parseInt(page, 10) || 1);
    const limitNumber = Math.min(50, Math.max(1, parseInt(limit, 10) || 10));
    const skip = (pageNumber - 1) * limitNumber;

    // -----------------------------
    // 1. FIND REAL PROVIDER SERVICES
    // -----------------------------

    const providerFilter = {
      verificationStatus: "approved",
    };

    if (providerCategory) {
      providerFilter.providerCategory = providerCategory.toLowerCase();
    }

    if (state) {
      providerFilter["location.state"] = new RegExp(
        `^${escapeRegex(state)}$`,
        "i"
      );
    }

    if (city) {
      providerFilter["location.city"] = new RegExp(
        `^${escapeRegex(city)}$`,
        "i"
      );
    }

    if (area) {
      providerFilter["location.area"] = new RegExp(
        `^${escapeRegex(area)}$`,
        "i"
      );
    }

    const providers = await Provider.find(providerFilter).select("_id");
    const providerIds = providers.map((provider) => provider._id);

    const serviceFilter = {
      provider: { $in: providerIds },
      isActive: true,
    };

    if (category) {
      serviceFilter.category = new RegExp(
        `^${escapeRegex(category)}$`,
        "i"
      );
    }

    if (search) {
      const searchRegex = new RegExp(escapeRegex(search), "i");

      serviceFilter.$or = [
        { title: searchRegex },
        { description: searchRegex },
      ];
    }

    // -----------------------------
    // 2. FILTER DEMO PROVIDERS
    // -----------------------------

    let filteredDemoProviders = [...demoProviders];

    if (providerCategory) {
      filteredDemoProviders = filteredDemoProviders.filter(
        (provider) =>
          provider.providerCategory === providerCategory.toLowerCase()
      );
    }

    if (category) {
      filteredDemoProviders = filteredDemoProviders.filter((provider) =>
        provider.service.toLowerCase().includes(category.toLowerCase())
      );
    }

    if (city) {
      filteredDemoProviders = filteredDemoProviders.filter(
        (provider) =>
          provider.city.toLowerCase() === city.toLowerCase()
      );
    }

    // The supplied demo dataset has a broad city/location label
    // and a separate area field, but no separate state field.
    if (state) {
      filteredDemoProviders = filteredDemoProviders.filter(
        (provider) =>
          provider.city.toLowerCase() === state.toLowerCase()
      );
    }

    if (area) {
      filteredDemoProviders = filteredDemoProviders.filter(
        (provider) =>
          provider.area.toLowerCase() === area.toLowerCase()
      );
    }

    if (search) {
      const searchRegex = new RegExp(escapeRegex(search), "i");

      filteredDemoProviders = filteredDemoProviders.filter((provider) =>
        searchRegex.test(provider.name) ||
        searchRegex.test(provider.service) ||
        searchRegex.test(provider.city) ||
        searchRegex.test(provider.area)
      );
    }

    // Convert demo providers into a service-like response structure
    const demoServices = filteredDemoProviders.map((provider) => ({
      id: `demo_service_${provider.id}`,
      title: provider.service,
      category: provider.service,
      price: provider.priceFrom,
      pricingType: "starting_from",
      currency: "NGN",
      provider: {
        id: provider.id,
        businessName: provider.name,
        providerCategory: provider.providerCategory,
        location: {
          city: provider.city,
          area: provider.area,
        },
        averageRating: provider.rating,
        totalReviews: provider.reviewCount,
        demoVerificationStatus: provider.demoVerificationStatus,
        verificationLabel: provider.verificationLabel,
      },
      source: "demo",
      isDemo: true,
      isBookable: false,
      availability: provider.availability,
    }));

    // -----------------------------
    // 3. COUNT BOTH SOURCES
    // -----------------------------

    const [realTotal, demoTotal] = await Promise.all([
      Service.countDocuments(serviceFilter),
      Promise.resolve(demoServices.length),
    ]);

    const total = realTotal + demoTotal;
    const totalPages = Math.ceil(total / limitNumber);

    // -----------------------------
    // 4. PAGINATE COMBINED RESULTS
    // -----------------------------

    // Real services appear first.
    // Demo services follow real services.

    const realStart = Math.min(skip, realTotal);
    const realEnd = Math.min(skip + limitNumber, realTotal);
    const realLimit = Math.max(0, realEnd - realStart);

    let realServices = [];

    if (realLimit > 0) {
      realServices = await Service.find(serviceFilter)
        .populate(
          "provider",
          "businessName bio location providerCategory averageRating totalReviews aiProfile.approved"
        )
        .sort({ createdAt: -1 })
        .skip(realStart)
        .limit(realLimit);
    }

    // Calculate which demo records belong on this page
    const demoStart = Math.max(0, skip - realTotal);
    const demoEnd = Math.min(
      demoTotal,
      Math.max(0, skip + limitNumber - realTotal)
    );

    const pageDemoServices = demoServices.slice(demoStart, demoEnd);

    const combinedServices = [
      ...realServices.map((service) => ({
        ...service.toObject(),
        source: "real",
        isDemo: false,
        isBookable: true,
      })),
      ...pageDemoServices,
    ];

    return res.status(200).json({
      success: true,
      message: "Services retrieved successfully.",
      results: combinedServices.length,
      pagination: {
        total,
        realTotal,
        demoTotal,
        page: pageNumber,
        limit: limitNumber,
        totalPages,
        hasNextPage: pageNumber < totalPages,
        hasPreviousPage: pageNumber > 1,
      },
      data: {
        services: combinedServices,
      },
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
