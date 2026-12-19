const Verification = require("../models/verification.models");
const Provider = require("../models/provider.models");
const User = require("../models/user.models");

const uploadIdentityDocument = require("../helpers/uploadIdentityDocument");
const extractIdentityText = require("../helpers/extractIdentityText");

const cloudinary = require("../configs/cloudinary");
const createNotification = require("../helpers/createNotification");

// Check actual file content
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
    buffer
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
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
  let verificationSaved = false;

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

    // Validate actual file content.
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

    // OCR processing
    let ocrResult = {
      extractedName: null,
      confidence: null,
      status: "not_supported",
    };

    // Tesseract processes images, not PDFs directly.
    if (actualFileType.startsWith("image/")) {
      ocrResult = await extractIdentityText(req.file.buffer);
    }

    // Upload original document privately to Cloudinary.
    uploadedDocument = await uploadIdentityDocument(req.file.buffer);

    const verificationData = {
      documentType,

      documentPublicId: uploadedDocument.publicId,
      resourceType: uploadedDocument.resourceType,
      documentFormat: uploadedDocument.format,

      ocrStatus: ocrResult.status,
      extractedName: ocrResult.extractedName,
      ocrConfidence: ocrResult.confidence,
      ocrProcessedAt: new Date(),

      status: "pending",
      rejectionReason: null,
      reviewedBy: null,
      reviewedAt: null,
    };

    let verification;

    if (existingVerification) {
      Object.assign(existingVerification, verificationData);
      verification = await existingVerification.save();
    } else {
      verification = await Verification.create({
        provider: provider._id,
        ...verificationData,
      });
    }

    // Mark the document as safely saved in the database.
    verificationSaved = true;

    // Update ONLY the identity verification status.
    // Do not change the provider profile approval status.
    provider.identityVerificationStatus = "pending";
    await provider.save();

    // Notify admins. Notification failure must not invalidate
    // an identity document that has already been submitted.
    try {
      const admins = await User.find({
        role: "admin",
        isActive: true,
      }).select("_id");

      await Promise.all(
        admins.map((admin) =>
          createNotification({
            recipient: admin._id,
            title: "New Identity Verification",
            message:
              "A provider has submitted an identity document for review.",
            type: "identity_verification_submitted",
          }),
        ),
      );
    } catch (notificationError) {
      console.error(
        "Identity submission notification error:",
        notificationError.message,
      );
    }

    // Delete the previous rejected document after successful replacement.
    if (previousDocument?.publicId) {
      try {
        await cloudinary.uploader.destroy(previousDocument.publicId, {
          resource_type: previousDocument.resourceType,
          type: "authenticated",
        });
      } catch (cleanupError) {
        console.error(
          "Previous verification document cleanup error:",
          cleanupError.message,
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
        ocrStatus: verification.ocrStatus,
        createdAt: verification.createdAt,
      },
    });
  } catch (error) {
    // Clean up newly uploaded document if submission fails.
    if (uploadedDocument?.publicId && !verificationSaved) {
      try {
        await cloudinary.uploader.destroy(uploadedDocument.publicId, {
          resource_type: uploadedDocument.resourceType,
          type: "authenticated",
        });
      } catch (cleanupError) {
        console.error("Identity document cleanup error:", cleanupError.message);
      }
    }

    console.error("Submit verification error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to submit identity verification.",
    });
  }
};

// Get current user's verification status.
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
