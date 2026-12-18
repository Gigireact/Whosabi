const Provider = require("../models/provider.models");
const Service = require("../models/service.models");
const Portfolio = require("../models/portfolio.models");
const generateProviderProfile = require("../helpers/generateProviderProfile");

const generateProviderProfileDraft = async (req, res) => {
  try {
    const {
      profession,
      specialization = "",
      rough_notes = "",
      tone = "professional",
    } = req.body;

    // 1. Find the authenticated user's real provider profile.
    const provider = await Provider.findOne({
      user: req.user._id,
    });

    if (!provider) {
      return res.status(404).json({
        success: false,
        message: "Create a provider profile before generating an AI profile.",
      });
    }

    // 2. Retrieve the provider's active services.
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

    // 3. Determine the profession from the provider's actual services.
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

    // Only send services belonging to the selected profession.
    const selectedServices = services.filter(
      (service) =>
        service.category?.toLowerCase() ===
        selectedProfession.toLowerCase()
    );

    // 4. Validate optional provider-supplied information.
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

    // 5. Retrieve actual portfolio records.
    const portfolioItems = await Portfolio.find({
      provider: provider._id,
    }).lean();

    const relevantPortfolio = portfolioItems.filter(
      (item) =>
        !item.category ||
        item.category.toLowerCase() === selectedProfession.toLowerCase()
    );

    // 6. Prepare the request using trusted MongoDB data.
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

    // 7. Call the external Profile Builder.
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

    // 8. Map generated service descriptions to real Service records.
    const generatedServices = generated.service_descriptions.map(
      (item) => {
        const matchingServices = selectedServices.filter(
          (service) =>
            service.title.toLowerCase() ===
            item.service?.toLowerCase()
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
      }
    );

    // 9. Map generated portfolio captions to real Portfolio records.
    const generatedCaptions = generated.portfolio_captions.map(
      (item) => {
        const matchingPortfolio = relevantPortfolio.find(
          (portfolio) =>
            portfolio._id.toString() ===
            item.portfolio_item_id
        );

        if (
          !matchingPortfolio ||
          typeof item.caption !== "string"
        ) {
          throw new Error(
            "Unable to safely match a generated portfolio caption."
          );
        }

        return {
          portfolioItemId: matchingPortfolio._id,
          caption: item.caption,
        };
      }
    );

    // 10. Save only as a draft. Never publish automatically.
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

module.exports = {
  generateProviderProfileDraft,
};
