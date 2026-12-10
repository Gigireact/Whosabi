const Verification = require("../models/verification.models");
const Provider = require("../models/provider.models");
const uploadIdentityDocument = require("../helpers/uploadIdentityDocument");
const cloudinary = require("../configs/cloudinary");
const createNotification = require("../helpers/createNotification");
const User = require("../models/user.models");

// Check the actual file content
const getVerifiedFileType = (buffer) => {
  // JPEG
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return "image/jpeg";
  }

  // PNG
  if (
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    )
  ) {
    return "image/png";
  }

  // WebP
  if (
    buffer.length >= 12 &&
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "image/webp";
  }

  // PDF
  if (buffer.length >= 5 && buffer.toString("ascii", 0, 5) === "%PDF-") {
    return "application/pdf";
  }

  return null;
};

// Submit identity document

const submitVerification = async (req, res) => {
  let uploadedDocument = null;

  try {
    const { documentType } = req.body;

    const allowedDocumentTypes = [
      "nin",
      "international_passport",
      "drivers_license",
      "voters_card",
    ];

    if (!allowedDocumentTypes.includes(documentType)) {
      return res.status(400).json({
        success: false,
        message: "Select a valid identity document type.",
      });
    }

    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "Identity document file is required.",
      });
    }

    // Verify actual file signature against declared MIME type
    const actualFileType = getVerifiedFileType(req.file.buffer);

    if (!actualFileType || actualFileType !== req.file.mimetype) {
      return res.status(400).json({
        success: false,
        message: "The uploaded file content does not match its file type.",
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

    const existingVerification = await Verification.findOne({
      provider: provider._id,
    }).select("+documentPublicId +resourceType +documentFormat");

    // Preserve the old document details before changing anything
    const previousDocument = existingVerification
      ? {
          publicId: existingVerification.documentPublicId,
          resourceType: existingVerification.resourceType,
        }
      : null;

    if (
      existingVerification &&
      ["pending", "approved"].includes(existingVerification.status)
    ) {
      return res.status(409).json({
        success: false,
        message:
          "You already have a pending or approved identity verification.",
      });
    }

    // Upload new document to private Cloudinary storage
    uploadedDocument = await uploadIdentityDocument(req.file.buffer);

    let verification;

    if (existingVerification) {
      // Allow rejected providers to submit again
      existingVerification.documentType = documentType;
      existingVerification.documentPublicId = uploadedDocument.publicId;
      existingVerification.resourceType = uploadedDocument.resourceType;
      existingVerification.documentFormat = uploadedDocument.format;
      existingVerification.status = "pending";
      existingVerification.rejectionReason = null;
      existingVerification.reviewedBy = null;
      existingVerification.reviewedAt = null;

      verification = await existingVerification.save();
    } else {
      verification = await Verification.create({
        provider: provider._id,
        documentType,
        documentPublicId: uploadedDocument.publicId,
        resourceType: uploadedDocument.resourceType,
        documentFormat: uploadedDocument.format,
        status: "pending",
      });
    }

    await Provider.findByIdAndUpdate(provider._id, {
      verificationStatus: "pending",
      verificationReason: null,
    });

    
    // Notify admins that a new identity document needs review
    const admins = await User.find({
      role: "admin",
      isActive: true,
    }).select("_id");

    await Promise.all(
      admins.map((admin) =>
        createNotification({
          recipient: admin._id,
          title: "New Identity Verification",
          message: "A provider has submitted an identity document for review.",
          type: "provider_verification_submitted",
        })
      )
    );

    // Delete the previous rejected document after successful database save
    if (previousDocument?.publicId) {
      try {
        await cloudinary.uploader.destroy(
          previousDocument.publicId,
          {
            resource_type: previousDocument.resourceType,
            type: "authenticated",
          }
        );
      } catch (cleanupError) {
        console.error(
          "Previous verification document cleanup error:",
          cleanupError.message
        );
      }
    }

    return res.status(201).json({
      success: true,
      message: "Identity document submitted successfully for review.",
      verification: {
        _id: verification._id,
        documentType: verification.documentType,
        status: verification.status,
        createdAt: verification.createdAt,
      },
    });
  } catch (error) {
    // Remove newly uploaded document if database operation fails
    if (uploadedDocument?.publicId) {
      try {
        await cloudinary.uploader.destroy(
          uploadedDocument.publicId,
          {
            resource_type: uploadedDocument.resourceType,
            type: "authenticated",
          }
        );
      } catch (cleanupError) {
        console.error(
          "Identity document cleanup error:",
          cleanupError.message
        );
      }
    }

    console.error("Submit verification error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to submit identity verification.",
    });
  }
};


const getMyVerificationStatus = async (req, res) => {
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

    const verification = await Verification.findOne({
      provider: provider._id,
    });

    if (!verification) {
      return res.status(200).json({
        success: true,
        message: "You have not submitted an identity document yet.",
        verification: {
          status: "not_submitted",
        },
      });
    }

    return res.status(200).json({
      success: true,
      verification: {
        id: verification._id,
        documentType: verification.documentType,
        status: verification.status,
        rejectionReason: verification.rejectionReason,
        submittedAt: verification.createdAt,
        reviewedAt: verification.reviewedAt,
      },
    });
  } catch (error) {
    console.error("Get verification status error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve verification status.",
    });
  }
};



module.exports = {
  submitVerification,
  getMyVerificationStatus,
};