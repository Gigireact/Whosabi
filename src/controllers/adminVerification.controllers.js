
const mongoose = require("mongoose");
const Verification = require("../models/verification.models");
const Provider = require("../models/provider.models");
const cloudinary = require("../configs/cloudinary");
const createNotification = require("../helpers/createNotification");

// Get all pending identity verification submissions
const getPendingIdentityVerifications = async (req, res) => {
  try {
    const verifications = await Verification.find({
      status: "pending",
    })
      .select(
        "+extractedName +ocrStatus +ocrConfidence +ocrProcessedAt"
      )
      .populate({
        path: "provider",
        select: "businessName user",
        populate: {
          path: "user",
          select: "firstName lastName email phone",
        },
      })
      .sort({ createdAt: 1 });

    return res.status(200).json({
      success: true,
      count: verifications.length,
      verifications: verifications.map((verification) => {
        const user = verification.provider?.user;

        return {
          _id: verification._id,
          documentType: verification.documentType,
          status: verification.status,
          createdAt: verification.createdAt,

          provider: verification.provider,

          legalName: user
            ? `${user.firstName || ""} ${user.lastName || ""}`.trim()
            : null,

          ocr: {
            status: verification.ocrStatus,
            extractedName: verification.extractedName,
            confidence: verification.ocrConfidence,
            processedAt: verification.ocrProcessedAt,
          },
        };
      }),
    });
  } catch (error) {
    console.error("Get pending identity verifications error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve pending identity verifications.",
    });
  }
};


// Generate a temporary document access link for an admin
const getIdentityVerificationDocument = async (req, res) => {
  try {
    const { verificationId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(verificationId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid verification ID.",
      });
    }

    const verification = await Verification.findById(
      verificationId
    ).select("+documentPublicId +resourceType +documentFormat");

    if (!verification) {
      return res.status(404).json({
        success: false,
        message: "Verification record not found.",
      });
    }

    if (verification.status !== "pending") {
      return res.status(400).json({
        success: false,
        message: "Only pending verification documents can be accessed.",
      });
    }

    const expiresAt = Math.floor(Date.now() / 1000) + 300;

    const documentUrl = cloudinary.utils.private_download_url(
      verification.documentPublicId,
      verification.documentFormat,
      {
        resource_type: verification.resourceType,
        type: "authenticated",
        expires_at: expiresAt,
      }
    );

    return res.status(200).json({
      success: true,
      message: "Temporary document access link generated.",
      documentUrl,
      expiresAt: new Date(expiresAt * 1000),
    });
  } catch (error) {
    console.error("Get identity verification document error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to generate document access link.",
    });
  }
};


// Approve identity verification
const approveIdentityVerification = async (req, res) => {
  let session;

  try {
    const { verificationId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(verificationId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid verification ID.",
      });
    }

    session = await mongoose.startSession();
    session.startTransaction();

    const verification = await Verification.findById(
      verificationId
    ).session(session);

    if (!verification) {
      await session.abortTransaction();

      return res.status(404).json({
        success: false,
        message: "Verification record not found.",
      });
    }

    if (verification.status !== "pending") {
      await session.abortTransaction();

      return res.status(400).json({
        success: false,
        message: "This verification is no longer pending.",
      });
    }

    const provider = await Provider.findById(
      verification.provider
    ).session(session);

    if (!provider) {
      await session.abortTransaction();

      return res.status(404).json({
        success: false,
        message: "Associated provider profile not found.",
      });
    }

    // Update identity verification only.
    verification.status = "approved";
    verification.rejectionReason = null;
    verification.reviewedBy = req.user._id;
    verification.reviewedAt = new Date();

    provider.identityVerificationStatus = "approved";

    await verification.save({ session });
    await provider.save({ session });

    await session.commitTransaction();

    // Notify provider after the database transaction succeeds.
    try {
      await createNotification({
        recipient: provider.user,
        title: "Identity Verification Approved",
        message:
          "Congratulations! Your identity document has been approved. Your provider profile will still undergo its separate review.",
        type: "identity_verification_approved",
      });
    } catch (notificationError) {
      console.error(
        "Identity approval notification error:",
        notificationError.message
      );
    }

    return res.status(200).json({
      success: true,
      message: "Identity verification approved successfully.",
      verification: {
        _id: verification._id,
        status: verification.status,
        reviewedAt: verification.reviewedAt,
      },
      provider: {
        _id: provider._id,
        identityVerificationStatus: provider.identityVerificationStatus,
        verificationStatus: provider.verificationStatus,
      },
    });
  } catch (error) {
    if (session?.inTransaction()) {
      await session.abortTransaction();
    }

    console.error("Approve identity verification error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to approve identity verification.",
    });
  } finally {
    if (session) {
      await session.endSession();
    }
  }
};


// Reject identity verification
const rejectIdentityVerification = async (req, res) => {
  let session;

  try {
    const { verificationId } = req.params;
    const { reason } = req.body;

    if (!mongoose.Types.ObjectId.isValid(verificationId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid verification ID.",
      });
    }

    if (
      typeof reason !== "string" ||
      !reason.trim() ||
      reason.trim().length > 500
    ) {
      return res.status(400).json({
        success: false,
        message: "A rejection reason of up to 500 characters is required.",
      });
    }

    session = await mongoose.startSession();
    session.startTransaction();

    const verification = await Verification.findById(
      verificationId
    ).session(session);

    if (!verification) {
      await session.abortTransaction();

      return res.status(404).json({
        success: false,
        message: "Verification record not found.",
      });
    }

    if (verification.status !== "pending") {
      await session.abortTransaction();

      return res.status(400).json({
        success: false,
        message: "This verification is no longer pending.",
      });
    }

    const provider = await Provider.findById(
      verification.provider
    ).session(session);

    if (!provider) {
      await session.abortTransaction();

      return res.status(404).json({
        success: false,
        message: "Associated provider profile not found.",
      });
    }

    // Update identity verification only.
    verification.status = "rejected";
    verification.rejectionReason = reason.trim();
    verification.reviewedBy = req.user._id;
    verification.reviewedAt = new Date();

    provider.identityVerificationStatus = "rejected";

    await verification.save({ session });
    await provider.save({ session });

    await session.commitTransaction();

    // Notify provider after the database transaction succeeds.
    try {
      await createNotification({
        recipient: provider.user,
        title: "Identity Verification Rejected",
        message: `Your identity verification was rejected. Reason: ${reason.trim()}. Please review the reason and submit a new document.`,
        type: "identity_verification_rejected",
      });
    } catch (notificationError) {
      console.error(
        "Identity rejection notification error:",
        notificationError.message
      );
    }

    return res.status(200).json({
      success: true,
      message: "Identity verification rejected.",
      verification: {
        _id: verification._id,
        status: verification.status,
        rejectionReason: verification.rejectionReason,
        reviewedAt: verification.reviewedAt,
      },
      provider: {
        _id: provider._id,
        identityVerificationStatus: provider.identityVerificationStatus,
        verificationStatus: provider.verificationStatus,
      },
    });
  } catch (error) {
    if (session?.inTransaction()) {
      await session.abortTransaction();
    }

    console.error("Reject identity verification error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to reject identity verification.",
    });
  } finally {
    if (session) {
      await session.endSession();
    }
  }
};


module.exports = {
  getPendingIdentityVerifications,
  getIdentityVerificationDocument,
  approveIdentityVerification,
  rejectIdentityVerification,
};
