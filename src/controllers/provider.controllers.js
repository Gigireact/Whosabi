const Provider = require("../models/provider.models");
const demoProviders = require("../data/demoProviders");
const {
  client: paystack,
  isTestModeConfigured,
} = require("../configs/paystack");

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

const getPaystackBanks = async (req, res) => {
  try {
    if (!isTestModeConfigured()) {
      return res.status(503).json({
        success: false,
        message: "Paystack test mode is not configured.",
      });
    }

    const response = await paystack.get("/bank", {
      params: { country: "nigeria", currency: "NGN" },
    });

    return res.status(200).json({
      success: true,
      data: {
        banks: response.data.data,
      },
    });
  } catch (error) {
    console.error("Get Paystack banks error:", error);
    return res.status(502).json({
      success: false,
      message: "Unable to retrieve the bank list.",
    });
  }
};

const setupPayoutAccount = async (req, res) => {
  try {
    if (!isTestModeConfigured()) {
      return res.status(503).json({
        success: false,
        message: "Paystack test mode is not configured.",
      });
    }

    const { bankCode, accountNumber } = req.body;

    if (
      typeof bankCode !== "string" ||
      !bankCode.trim() ||
      typeof accountNumber !== "string" ||
      !/^\d{10}$/.test(accountNumber)
    ) {
      return res.status(400).json({
        success: false,
        message: "Select a bank and enter a valid 10-digit account number.",
      });
    }

    const provider = await Provider.findOne({ user: req.user._id });

    if (!provider) {
      return res.status(404).json({
        success: false,
        message: "Provider profile not found.",
      });
    }

    const resolved = await paystack.get("/bank/resolve", {
      params: {
        account_number: accountNumber,
        bank_code: bankCode,
      },
    });

    const accountName = resolved.data?.data?.account_name;

    if (!resolved.data.status || !accountName) {
      return res.status(400).json({
        success: false,
        message: "Paystack could not resolve this bank account.",
      });
    }

    const recipientResponse = await paystack.post("/transferrecipient", {
      type: "nuban",
      name: accountName,
      account_number: accountNumber,
      bank_code: bankCode,
      currency: "NGN",
    });

    const recipientCode = recipientResponse.data?.data?.recipient_code;

    if (!recipientResponse.data.status || !recipientCode) {
      return res.status(502).json({
        success: false,
        message: "Unable to create a Paystack payout recipient.",
      });
    }

    provider.payoutAccount = {
      bankCode,
      accountNumber,
      accountName,
      recipientCode,
      status: "verified",
    };

    await provider.save();

    return res.status(200).json({
      success: true,
      message: "Payout account verified and saved.",
      data: {
        payoutAccount: {
          accountName,
          bankCode,
          accountNumberLastFour: accountNumber.slice(-4),
          status: "verified",
        },
      },
      notice:
        "Paystack test mode only. This recipient cannot receive real payouts.",
    });
  } catch (error) {
    console.error("Setup payout account error:", error);
    return res.status(502).json({
      success: false,
      message: "Unable to verify the payout account.",
    });
  }
};


const getDemoProviders = async (req, res) => {
  try {
    const {
      providerCategory,
      service,
      city,
      area,
      search,
      page = 1,
      limit = 20,
    } = req.query;

    let filteredProviders = [...demoProviders];

    // Filter by provider type: artisan or digital_freelancer
    if (providerCategory) {
      filteredProviders = filteredProviders.filter(
        (provider) =>
          provider.providerCategory.toLowerCase() ===
          providerCategory.toLowerCase()
      );
    }

    // Filter by service
    if (service) {
      filteredProviders = filteredProviders.filter((provider) =>
        provider.service.toLowerCase().includes(service.toLowerCase())
      );
    }

    // Filter by city
    if (city) {
      filteredProviders = filteredProviders.filter(
        (provider) =>
          provider.city.toLowerCase() === city.toLowerCase()
      );
    }

    // Filter by area
    if (area) {
      filteredProviders = filteredProviders.filter(
        (provider) =>
          provider.area.toLowerCase() === area.toLowerCase()
      );
    }

    // Search provider name, service, city or area
    if (search) {
      const searchTerm = search.toLowerCase();

      filteredProviders = filteredProviders.filter((provider) => {
        return (
          provider.name.toLowerCase().includes(searchTerm) ||
          provider.service.toLowerCase().includes(searchTerm) ||
          provider.city.toLowerCase().includes(searchTerm) ||
          provider.area.toLowerCase().includes(searchTerm)
        );
      });
    }

    const currentPage = Math.max(parseInt(page, 10) || 1, 1);
    const pageLimit = Math.min(
      Math.max(parseInt(limit, 10) || 20, 1),
      100
    );

    const total = filteredProviders.length;
    const totalPages = Math.ceil(total / pageLimit);
    const startIndex = (currentPage - 1) * pageLimit;

    const providers = filteredProviders.slice(
      startIndex,
      startIndex + pageLimit
    ).map((provider) => ({
      ...provider,
      currency: "NGN",
      source: "demo",
      isDemo: true,
      isBookable: false,
    }));

    return res.status(200).json({
      success: true,
      message: "Demo providers retrieved successfully.",
      data: {
        providers,
        pagination: {
          total,
          page: currentPage,
          limit: pageLimit,
          totalPages,
          hasNextPage: currentPage < totalPages,
          hasPreviousPage: currentPage > 1,
        },
      },
    });
  } catch (error) {
    console.error("Get demo providers error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve demo providers.",
    });
  }
};


module.exports = {
  createProviderProfile,
  getMyProviderProfile,
  updateMyProviderProfile,
  getPaystackBanks,
  setupPayoutAccount,
  getDemoProviders,
};
