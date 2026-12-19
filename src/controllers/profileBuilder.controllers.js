const Provider = require("../models/provider.models");
const Service = require("../models/service.models");
const Portfolio = require("../models/portfolio.models");
const generateProviderProfile = require("../helpers/generateProviderProfile");

// Generate an AI profile draft
const generateProviderProfileDraft = async (req, res) => {
  try {
    const {
      profession,
      specialization = "",
      rough_notes = "",
      tone = "professional",
    } = req.body;

    const provider = await Provider.findOne({
      user: req.user._id,
    });

    if (!provider) {
      return res.status(404).json({
        success: false,
        message: "Create a provider profile before generating an AI profile.",
      });
    }

    const services = await Service.find({
      provider: provider._id,
      isActive: true,
    }).lean();

    if (!services.length) {
      return res.status(400).json({
        success: false,
        message: "Add at least one active service before generating your profile.",
      });
    }

    const professions = [
      ...new Set(
        services
          .map((service) => service.category?.trim())
          .filter(Boolean)
      ),
    ];

    let selectedProfession;

    if (profession !== undefined) {
      if (typeof profession !== "string" || !profession.trim()) {
        return res.status(400).json({
          success: false,
          message: "Please provide a valid profession.",
        });
      }

      selectedProfession = professions.find(
        (item) =>
          item.toLowerCase() === profession.trim().toLowerCase()
      );

      if (!selectedProfession) {
        return res.status(400).json({
          success: false,
          message: "Selected profession must match one of your service categories.",
          availableProfessions: professions,
        });
      }
    } else if (professions.length === 1) {
      selectedProfession = professions[0];
    } else {
      return res.status(400).json({
        success: false,
        message: "Please select the profession for this profile.",
        availableProfessions: professions,
      });
    }

    const selectedServices = services.filter(
      (service) =>
        service.category?.toLowerCase() ===
        selectedProfession.toLowerCase()
    );

    if (
      typeof specialization !== "string" ||
      specialization.length > 150 ||
      typeof rough_notes !== "string" ||
      rough_notes.length > 1000 ||
      !["professional", "friendly", "confident"].includes(tone)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid specialization, notes, or tone.",
      });
    }

    const portfolioItems = await Portfolio.find({
      provider: provider._id,
    }).lean();

    const relevantPortfolio = portfolioItems.filter(
      (item) =>
        !item.category ||
        item.category.toLowerCase() === selectedProfession.toLowerCase()
    );

    const profileData = {
      provider_category:
        provider.providerCategory === "digital_freelancer"
          ? "Digital Freelancer"
          : "Artisan",
      profession: selectedProfession,
      skills: provider.skills,
      services: selectedServices.map((service) => service.title),
      location: [
        provider.location.area,
        provider.location.city,
        provider.location.state,
      ]
        .filter(Boolean)
        .join(", "),
      years_of_experience: provider.experience,
      specialization: specialization.trim(),
      rough_notes: rough_notes.trim(),
      portfolio_items: relevantPortfolio.map((item) => ({
        item_id: item._id.toString(),
        description: item.description || item.title,
      })),
      tone,
    };

    const generated = await generateProviderProfile(profileData);

    if (
      !generated ||
      typeof generated.headline !== "string" ||
      typeof generated.summary !== "string" ||
      !Array.isArray(generated.skill_tags) ||
      !Array.isArray(generated.service_descriptions) ||
      !Array.isArray(generated.portfolio_captions)
    ) {
      return res.status(502).json({
        success: false,
        message: "Profile Builder returned an incomplete response.",
      });
    }

    const generatedServices = generated.service_descriptions.map((item) => {
      const matchingServices = selectedServices.filter(
        (service) =>
          service.title.toLowerCase() === item.service?.toLowerCase()
      );

      if (
        matchingServices.length !== 1 ||
        typeof item.description !== "string"
      ) {
        throw new Error(
          `Unable to safely match generated service: ${item.service}`
        );
      }

      return {
        serviceId: matchingServices[0]._id,
        service: matchingServices[0].title,
        description: item.description,
      };
    });

    const generatedCaptions = generated.portfolio_captions.map((item) => {
      const matchingPortfolio = relevantPortfolio.find(
        (portfolio) =>
          portfolio._id.toString() === item.portfolio_item_id
      );

      if (!matchingPortfolio || typeof item.caption !== "string") {
        throw new Error(
          "Unable to safely match a generated portfolio caption."
        );
      }

      return {
        portfolioItemId: matchingPortfolio._id,
        caption: item.caption,
      };
    });

    // Ensure the nested object exists, including for older provider records.
    if (!provider.aiProfile) {
      provider.aiProfile = {
        draft: null,
        approved: null,
      };
    }

    provider.aiProfile.draft = {
      headline: generated.headline.trim(),
      summary: generated.summary.trim(),
      skillTags: generated.skill_tags,
      serviceDescriptions: generatedServices,
      portfolioCaptions: generatedCaptions,
      generatedAt: new Date(),
    };

    await provider.save();

    return res.status(200).json({
      success: true,
      message: "AI profile draft generated successfully. Please review it before approval.",
      data: {
        draft: provider.aiProfile.draft,
        generator: generated.generator,
        warnings: generated.warnings || [],
      },
    });
  } catch (error) {
    console.error("Generate provider profile error:", error);

    return res.status(error.statusCode || 500).json({
      success: false,
      message:
        error.statusCode === 504
          ? "Profile generation timed out. Please try again."
          : error.statusCode === 503
            ? "Profile Builder is currently unavailable."
            : error.statusCode === 502
              ? "Profile Builder returned an invalid response."
              : "Unable to generate your profile draft.",
    });
  }
};


// Edit an existing AI profile draft
const updateProviderProfileDraft = async (req, res) => {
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

    const draft = provider.aiProfile?.draft;

    if (!draft) {
      return res.status(404).json({
        success: false,
        message: "You do not have an AI profile draft to edit.",
      });
    }

    const allowedFields = [
      "headline",
      "summary",
      "skillTags",
      "serviceDescriptions",
      "portfolioCaptions",
    ];

    const submittedFields = Object.keys(req.body || {});

    if (
      !submittedFields.length ||
      submittedFields.some((field) => !allowedFields.includes(field))
    ) {
      return res.status(400).json({
        success: false,
        message: "Provide at least one valid draft field to update.",
        allowedFields,
      });
    }

    // Validate and update headline.
    if (req.body.headline !== undefined) {
      if (
        typeof req.body.headline !== "string" ||
        !req.body.headline.trim() ||
        req.body.headline.trim().length > 120
      ) {
        return res.status(400).json({
          success: false,
          message: "Headline must be a non-empty string of at most 120 characters.",
        });
      }

      draft.headline = req.body.headline.trim();
    }

    // Validate and update summary.
    if (req.body.summary !== undefined) {
      if (
        typeof req.body.summary !== "string" ||
        !req.body.summary.trim() ||
        req.body.summary.trim().length > 2000
      ) {
        return res.status(400).json({
          success: false,
          message: "Summary must be a non-empty string of at most 2000 characters.",
        });
      }

      draft.summary = req.body.summary.trim();
    }

    // Validate and update skill tags.
    if (req.body.skillTags !== undefined) {
      const { skillTags } = req.body;

      if (
        !Array.isArray(skillTags) ||
        skillTags.length > 30 ||
        skillTags.some(
          (tag) =>
            typeof tag !== "string" ||
            !tag.trim() ||
            tag.trim().length > 50
        )
      ) {
        return res.status(400).json({
          success: false,
          message: "Skill tags must be an array of non-empty strings, with a maximum of 30 tags and 50 characters per tag.",
        });
      }

      draft.skillTags = skillTags.map((tag) => tag.trim());
    }

    // Update only service descriptions already present in this draft.
    if (req.body.serviceDescriptions !== undefined) {
      const updates = req.body.serviceDescriptions;

      if (!Array.isArray(updates)) {
        return res.status(400).json({
          success: false,
          message: "Service descriptions must be an array.",
        });
      }

      const existingServices = draft.serviceDescriptions || [];
      const seenServiceIds = new Set();

      for (const item of updates) {
        if (
          !item ||
          typeof item.serviceId !== "string" ||
          typeof item.description !== "string" ||
          !item.description.trim() ||
          item.description.trim().length > 2000
        ) {
          return res.status(400).json({
            success: false,
            message: "Each service update must contain a valid serviceId and description.",
          });
        }

        if (seenServiceIds.has(item.serviceId)) {
          return res.status(400).json({
            success: false,
            message: "Duplicate service IDs are not allowed.",
          });
        }

        seenServiceIds.add(item.serviceId);

        const existing = existingServices.find(
          (service) => service.serviceId.toString() === item.serviceId
        );

        if (!existing) {
          return res.status(400).json({
            success: false,
            message: "You can only edit services already included in your draft.",
          });
        }
      }

      draft.serviceDescriptions = existingServices.map((service) => {
        const update = updates.find(
          (item) =>
            item.serviceId === service.serviceId.toString()
        );

        return update
          ? {
              serviceId: service.serviceId,
              service: service.service,
              description: update.description.trim(),
            }
          : service;
      });
    }

    // Update only portfolio captions already present in this draft.
    if (req.body.portfolioCaptions !== undefined) {
      const updates = req.body.portfolioCaptions;

      if (!Array.isArray(updates)) {
        return res.status(400).json({
          success: false,
          message: "Portfolio captions must be an array.",
        });
      }

      const existingCaptions = draft.portfolioCaptions || [];
      const seenPortfolioIds = new Set();

      for (const item of updates) {
        if (
          !item ||
          typeof item.portfolioItemId !== "string" ||
          typeof item.caption !== "string" ||
          !item.caption.trim() ||
          item.caption.trim().length > 500
        ) {
          return res.status(400).json({
            success: false,
            message: "Each portfolio update must contain a valid portfolioItemId and caption.",
          });
        }

        if (seenPortfolioIds.has(item.portfolioItemId)) {
          return res.status(400).json({
            success: false,
            message: "Duplicate portfolio item IDs are not allowed.",
          });
        }

        seenPortfolioIds.add(item.portfolioItemId);

        const existing = existingCaptions.find(
          (caption) =>
            caption.portfolioItemId.toString() === item.portfolioItemId
        );

        if (!existing) {
          return res.status(400).json({
            success: false,
            message: "You can only edit captions already included in your draft.",
          });
        }
      }

      draft.portfolioCaptions = existingCaptions.map((caption) => {
        const update = updates.find(
          (item) =>
            item.portfolioItemId === caption.portfolioItemId.toString()
        );

        return update
          ? {
              portfolioItemId: caption.portfolioItemId,
              caption: update.caption.trim(),
            }
          : caption;
      });
    }

    await provider.save();

    return res.status(200).json({
      success: true,
      message: "AI profile draft updated successfully. Review it before approval.",
      data: {
        draft: provider.aiProfile.draft,
      },
    });
  } catch (error) {
    console.error("Update provider profile draft error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to update your AI profile draft.",
    });
  }
};

const approveProviderProfile = async (req, res) => {
  try {
    const provider = await Provider.findOne({ user: req.user._id });

    if (!provider) {
      return res.status(404).json({
        success: false,
        message: "Provider profile not found.",
      });
    }

    const draft = provider.aiProfile?.draft;

    if (!draft) {
      return res.status(404).json({
        success: false,
        message: "No AI profile draft found. Generate a draft first.",
      });
    }

    // Validate the required profile content.
    if (
      !draft.headline?.trim() ||
      !draft.summary?.trim() ||
      !Array.isArray(draft.skillTags) ||
      !Array.isArray(draft.serviceDescriptions) ||
      !Array.isArray(draft.portfolioCaptions)
    ) {
      return res.status(400).json({
        success: false,
        message: "The profile draft is incomplete and cannot be approved.",
      });
    }

    // Confirm that all linked services still belong to this provider.
    const serviceIds = draft.serviceDescriptions.map((item) =>
      item.serviceId.toString()
    );

    const uniqueServiceIds = [...new Set(serviceIds)];

    if (uniqueServiceIds.length !== serviceIds.length) {
      return res.status(400).json({
        success: false,
        message: "The draft contains duplicate service references.",
      });
    }

    if (uniqueServiceIds.length > 0) {
      const existingServices = await Service.find({
        _id: { $in: uniqueServiceIds },
        provider: provider._id,
      }).select("_id");

      if (existingServices.length !== uniqueServiceIds.length) {
        return res.status(400).json({
          success: false,
          message:
            "One or more services linked to this draft no longer exist or do not belong to you.",
        });
      }
    }

    // Confirm that all linked portfolio items still belong to this provider.
    const portfolioIds = draft.portfolioCaptions.map((item) =>
      item.portfolioItemId.toString()
    );

    const uniquePortfolioIds = [...new Set(portfolioIds)];

    if (uniquePortfolioIds.length !== portfolioIds.length) {
      return res.status(400).json({
        success: false,
        message: "The draft contains duplicate portfolio references.",
      });
    }

    if (uniquePortfolioIds.length > 0) {
      const existingPortfolioItems = await Portfolio.find({
        _id: { $in: uniquePortfolioIds },
        provider: provider._id,
      }).select("_id");

      if (existingPortfolioItems.length !== uniquePortfolioIds.length) {
        return res.status(400).json({
          success: false,
          message:
            "One or more portfolio items linked to this draft no longer exist or do not belong to you.",
        });
      }
    }

    // Approve a copy of the draft. Keep the original draft intact.
    const approvedAt = new Date();

    provider.aiProfile.approved = {
      headline: draft.headline,
      summary: draft.summary,
      skillTags: [...draft.skillTags],
      serviceDescriptions: draft.serviceDescriptions.map((item) => ({
        serviceId: item.serviceId,
        service: item.service,
        description: item.description,
      })),
      portfolioCaptions: draft.portfolioCaptions.map((item) => ({
        portfolioItemId: item.portfolioItemId,
        caption: item.caption,
      })),
      generatedAt: draft.generatedAt,
      approvedAt,
    };

    await provider.save();

    return res.status(200).json({
      success: true,
      message: "AI profile approved successfully.",
      data: {
        approved: provider.aiProfile.approved,
      },
    });
  } catch (error) {
    console.error("Approve provider profile error:", error);

    return res.status(500).json({
      success: false,
      message: "An error occurred while approving the AI profile.",
    });
  }
};


const getApprovedProviderProfile = async (req, res) => {
  try {
    const provider = await Provider.findOne({
      user: req.user._id,
    }).select("aiProfile");

    if (!provider) {
      return res.status(404).json({
        success: false,
        message: "Provider profile not found.",
      });
    }

    if (!provider.aiProfile?.approved) {
      return res.status(404).json({
        success: false,
        message: "You have not approved an AI profile yet.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Approved AI profile retrieved successfully.",
      data: {
        approved: provider.aiProfile.approved,
      },
    });
  } catch (error) {
    console.error("Get approved profile error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve approved AI profile.",
    });
  }
};


module.exports = {
  generateProviderProfileDraft,
  updateProviderProfileDraft,
  approveProviderProfile,
  getApprovedProviderProfile,
};
