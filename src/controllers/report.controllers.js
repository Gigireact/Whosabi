const mongoose = require("mongoose");

const Report = require("../models/report.models");
const Provider = require("../models/provider.models");
const Service = require("../models/service.models");
const Portfolio = require("../models/portfolio.models");

const createReport = async (req, res) => {
  try {
    const {
      targetModel,
      target,
      reason,
      description,
    } = req.body;

    const allowedModels = ["Provider", "Service", "Portfolio"];

    const allowedReasons = [
      "scam",
      "fraud",
      "inappropriate_content",
      "harassment",
      "misleading_information",
      "other",
    ];

    if (!allowedModels.includes(targetModel)) {
      return res.status(400).json({
        success: false,
        message: "Invalid report target type.",
      });
    }

    if (!mongoose.Types.ObjectId.isValid(target)) {
      return res.status(400).json({
        success: false,
        message: "A valid target ID is required.",
      });
    }

    if (!allowedReasons.includes(reason)) {
      return res.status(400).json({
        success: false,
        message: "Please select a valid report reason.",
      });
    }

    if (
      typeof description !== "string" ||
      !description.trim() ||
      description.trim().length > 1000
    ) {
      return res.status(400).json({
        success: false,
        message: "Description is required and must not exceed 1000 characters.",
      });
    }

    const targetModels = {
      Provider,
      Service,
      Portfolio,
    };

    const targetExists = await targetModels[targetModel].exists({
      _id: target,
    });

    if (!targetExists) {
      return res.status(404).json({
        success: false,
        message: "The content you are trying to report was not found.",
      });
    }

    const existingReport = await Report.findOne({
      reporter: req.user._id,
      targetModel,
      target,
      status: { $in: ["pending", "under_review"] },
    });

    if (existingReport) {
      return res.status(409).json({
        success: false,
        message: "You have already submitted a report for this content.",
      });
    }

    const report = await Report.create({
      reporter: req.user._id,
      targetModel,
      target,
      reason,
      description: description.trim(),
    });

    return res.status(201).json({
      success: true,
      message: "Report submitted successfully.",
      data: { report },
    });
  } catch (error) {
    console.error("Create report error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to submit report.",
    });
  }
};

module.exports = {
  createReport,
};
