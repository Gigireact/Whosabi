const mongoose = require("mongoose");
const Booking = require("../models/booking.models");
const Provider = require("../models/provider.models");
const User = require("../models/user.models");
const Report = require("../models/report.models");
const createNotification = require("../helpers/createNotification");


const getPendingVerifications = async (req, res) => {
  try {
    const providers = await Provider.find({
      verificationStatus: "pending",
    })
      .populate("user", "firstName lastName email phone")
      .sort({ createdAt: 1 })
      .lean();

    const providerIds = providers.map((provider) => provider._id);

    const identityVerifications = await Verification.find({
      provider: { $in: providerIds },
    })
      .select("provider status documentType reviewedAt")
      .lean();

    const verificationMap = new Map(
      identityVerifications.map((item) => [
        item.provider.toString(),
        item,
      ])
    );

    const results = providers.map((provider) => ({
      ...provider,
      identityVerification:
        verificationMap.get(provider._id.toString()) || null,
    }));

    return res.status(200).json({
      success: true,
      message: "Pending provider profiles retrieved successfully.",
      count: results.length,
      data: { providers: results },
    });
  } catch (error) {
    console.error("Get pending provider profiles error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve pending provider profiles.",
    });
  }
};


// Admin: Get all disputed bookings
// Admin: Get open disputes
const getDisputedBookings = async (req, res) => {
  try {
    const disputes = await Booking.find({
      status: "disputed",
      disputeStatus: { $in: ["open", "under_review"] },
    })
      .populate("client", "firstName lastName email phone")
      .populate("provider", "businessName location")
      .populate("service", "title category price")
      .sort({ disputedAt: -1 });

    return res.status(200).json({
      success: true,
      message: "Open disputes retrieved successfully.",
      results: disputes.length,
      data: { disputes },
    });
  } catch (error) {
    console.error("Get disputed bookings error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve disputes.",
    });
  }
};


const resolveDispute = async (req, res) => {
  try {
    const { bookingId } = req.params;
    const { disputeOutcome, adminNotes } = req.body;

    const validOutcomes = [
      "client_favor",
      "provider_favor",
      "mutual_agreement",
    ];

    if (!mongoose.Types.ObjectId.isValid(bookingId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid booking ID.",
      });
    }

    if (!validOutcomes.includes(disputeOutcome)) {
      return res.status(400).json({
        success: false,
        message: "A valid dispute outcome is required.",
      });
    }

    if (
      typeof adminNotes !== "string" ||
      !adminNotes.trim() ||
      adminNotes.trim().length > 2000
    ) {
      return res.status(400).json({
        success: false,
        message: "Admin notes are required and must not exceed 2000 characters.",
      });
    }

    const dispute = await Booking.findOne({
      _id: bookingId,
      status: "disputed",
    });

    if (!dispute) {
      return res.status(404).json({
        success: false,
        message: "Disputed booking not found.",
      });
    }

    if (dispute.disputeStatus === "resolved") {
      return res.status(409).json({
        success: false,
        message: "This dispute has already been resolved.",
      });
    }

    dispute.disputeStatus = "resolved";
    dispute.disputeOutcome = disputeOutcome;
    dispute.adminNotes = adminNotes.trim();
    dispute.resolvedBy = req.user._id;
    dispute.resolvedAt = new Date();

    await dispute.save();

    const provider = await Provider.findById(
      dispute.provider
    ).select("user");

    const outcomeMessages = {
      client_favor:
        "The admin has resolved your booking dispute in your favour.",
      provider_favor:
        "The admin has resolved the booking dispute in the provider's favour.",
      mutual_agreement:
        "The admin has resolved the booking dispute through mutual agreement.",
    };

    await Promise.all([
      createNotification({
        recipient: dispute.client,
        title: "Dispute Resolved",
        message: outcomeMessages[disputeOutcome],
        type: "dispute_resolved",
        relatedBooking: dispute._id,
      }),

      ...(provider?.user
        ? [
            createNotification({
              recipient: provider.user,
              title: "Dispute Resolved",
              message: outcomeMessages[disputeOutcome],
              type: "dispute_resolved",
              relatedBooking: dispute._id,
            }),
          ]
        : []),
    ]);

    return res.status(200).json({
      success: true,
      message: "Dispute resolved successfully.",
      data: { dispute },
    });
  } catch (error) {
    console.error("Resolve dispute error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to resolve dispute.",
    });
  }
};


const approveProvider = async (req, res) => {
  try {
    const { providerId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(providerId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid provider ID.",
      });
    }

    const provider = await Provider.findById(providerId);

    if (!provider) {
      return res.status(404).json({
        success: false,
        message: "Provider not found.",
      });
    }

    if (provider.verificationStatus !== "pending") {
      return res.status(400).json({
        success: false,
        message: "Provider is not awaiting profile approval.",
      });
    }

    // Identity verification must already be approved.
    const identityVerification = await require("../models/verification.models").findOne({
      provider: provider._id,
      status: "approved",
    });

    if (!identityVerification) {
      return res.status(400).json({
        success: false,
        message: "Provider must pass identity verification before profile approval.",
      });
    }

    provider.verificationStatus = "approved";
    provider.verificationReason = null;

    await provider.save();

    return res.status(200).json({
      success: true,
      message: "Provider profile approved successfully.",
      data: {
        providerId: provider._id,
        verificationStatus: provider.verificationStatus,
      },
    });
  } catch (error) {
    console.error("Approve provider error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to approve provider.",
    });
  }
};



const rejectProvider = async (req, res) => {
  try {
    const { providerId } = req.params;
    const { reason } = req.body;

    if (!mongoose.Types.ObjectId.isValid(providerId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid provider ID.",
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

    const provider = await Provider.findById(providerId);

    if (!provider) {
      return res.status(404).json({
        success: false,
        message: "Provider not found.",
      });
    }

    if (provider.verificationStatus !== "pending") {
      return res.status(400).json({
        success: false,
        message: "Provider is not awaiting profile approval.",
      });
    }

    provider.verificationStatus = "rejected";
    provider.verificationReason = reason.trim();

    await provider.save();

    return res.status(200).json({
      success: true,
      message: "Provider profile rejected successfully.",
      data: {
        providerId: provider._id,
        verificationStatus: provider.verificationStatus,
        rejectionReason: provider.verificationReason,
      },
    });
  } catch (error) {
    console.error("Reject provider error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to reject provider.",
    });
  }
};


const getAllUsers = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(
      50,
      Math.max(1, parseInt(req.query.limit, 10) || 20)
    );

    const search = req.query.search?.trim();

    const filter = {};

    if (search) {
      const escapedSearch = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

      filter.$or = [
        { firstName: { $regex: escapedSearch, $options: "i" } },
        { lastName: { $regex: escapedSearch, $options: "i" } },
        { email: { $regex: escapedSearch, $options: "i" } },
      ];
    }

    const [users, totalUsers] = await Promise.all([
      User.find(filter)
        .select("firstName lastName email phone role isActive isEmailVerified createdAt")
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),

      User.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      message: "Users retrieved successfully.",
      data: {
        users,
        pagination: {
          totalUsers,
          currentPage: page,
          totalPages: Math.ceil(totalUsers / limit),
          limit,
        },
      },
    });
  } catch (error) {
    console.error("Get all users error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve users.",
    });
  }
};


const getUserById = async (req, res) => {
  try {
    const { userId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid user ID.",
      });
    }

    const user = await User.findById(userId).select(
      "firstName lastName email phone profileImage role isActive isEmailVerified lastLogin createdAt"
    );

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "User retrieved successfully.",
      data: { user },
    });
  } catch (error) {
    console.error("Get user details error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve user details.",
    });
  }
};


const deactivateUser = async (req, res) => {
  try {
    const { userId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid user ID.",
      });
    }

    // Prevent an admin from deactivating their own account
    if (userId === req.user._id.toString()) {
      return res.status(400).json({
        success: false,
        message: "You cannot deactivate your own account.",
      });
    }

    const user = await User.findById(userId);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found.",
      });
    }

    // Protect other admin accounts
    if (user.role === "admin") {
      return res.status(403).json({
        success: false,
        message: "Admin accounts cannot be deactivated through this endpoint.",
      });
    }

    if (!user.isActive) {
      return res.status(400).json({
        success: false,
        message: "This account is already deactivated.",
      });
    }

    user.isActive = false;
    await user.save();

    return res.status(200).json({
      success: true,
      message: "User account deactivated successfully.",
    });
  } catch (error) {
    console.error("Deactivate user error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to deactivate user account.",
    });
  }
};


const reactivateUser = async (req, res) => {
  try {
    const { userId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid user ID.",
      });
    }

    const user = await User.findById(userId);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found.",
      });
    }

    if (user.role === "admin") {
      return res.status(403).json({
        success: false,
        message: "Admin accounts cannot be managed through this endpoint.",
      });
    }

    if (user.isActive) {
      return res.status(400).json({
        success: false,
        message: "This account is already active.",
      });
    }

    user.isActive = true;
    await user.save();

    return res.status(200).json({
      success: true,
      message: "User account reactivated successfully.",
    });
  } catch (error) {
    console.error("Reactivate user error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to reactivate user account.",
    });
  }
};


const getReports = async (req, res) => {
  try {
    const { status, page = 1, limit = 20 } = req.query;

    const filter = {};

    const allowedStatuses = [
      "pending",
      "under_review",
      "resolved",
      "dismissed",
    ];

    if (status) {
      if (!allowedStatuses.includes(status)) {
        return res.status(400).json({
          success: false,
          message: "Invalid report status.",
        });
      }

      filter.status = status;
    }

    const currentPage = Math.max(1, Number(page) || 1);
    const perPage = Math.min(50, Math.max(1, Number(limit) || 20));

    const [reports, totalReports] = await Promise.all([
      Report.find(filter)
        .populate("reporter", "firstName lastName email")
        .populate("target")
        .sort({ createdAt: -1 })
        .skip((currentPage - 1) * perPage)
        .limit(perPage),

      Report.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      count: reports.length,
      totalReports,
      currentPage,
      totalPages: Math.ceil(totalReports / perPage),
      reports,
    });
  } catch (error) {
    console.error("Get reports error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve reports.",
    });
  }
};


const updateReportStatus = async (req, res) => {
  try {
    const { reportId } = req.params;
    const { status, adminNotes } = req.body;

    if (!mongoose.Types.ObjectId.isValid(reportId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid report ID.",
      });
    }

    const allowedStatuses = [
      "under_review",
      "resolved",
      "dismissed",
    ];

    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid report status.",
      });
    }

    if (
      adminNotes !== undefined &&
      (typeof adminNotes !== "string" || adminNotes.trim().length > 2000)
    ) {
      return res.status(400).json({
        success: false,
        message: "Admin notes must not exceed 2000 characters.",
      });
    }

    const report = await Report.findById(reportId);

    if (!report) {
      return res.status(404).json({
        success: false,
        message: "Report not found.",
      });
    }

    if (["resolved", "dismissed"].includes(report.status)) {
      return res.status(400).json({
        success: false,
        message: "This report has already been closed.",
      });
    }

    report.status = status;

    if (adminNotes !== undefined) {
      report.adminNotes = adminNotes.trim();
    }

    report.reviewedBy = req.user._id;
    report.reviewedAt = new Date();

    await report.save();

    return res.status(200).json({
      success: true,
      message: "Report status updated successfully.",
      report,
    });
  } catch (error) {
    console.error("Update report status error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update report status.",
    });
  }
};




module.exports = {
  getPendingVerifications,
  getDisputedBookings,
  resolveDispute,
  approveProvider,
  rejectProvider,
  getAllUsers,
  getUserById,
  deactivateUser,
  reactivateUser,
  getReports,
  updateReportStatus,
};
