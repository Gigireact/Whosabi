
const express = require("express");
const router = express.Router();

const {
  getDisputedBookings,
  resolveDispute,
  getPendingVerifications,
  approveProvider,
  rejectProvider,
  getAllUsers,
  getUserById,
  deactivateUser,
  reactivateUser,
  getReports,
  updateReportStatus,
} = require("../controllers/admin.controllers");

const { protect } = require("../middlewares/auth");
const { adminOnly } = require("../middlewares/admin");

router.use(protect, adminOnly);

// Dispute management
router.get("/disputes", getDisputedBookings);
router.patch("/disputes/:bookingId/resolve", resolveDispute);

// Provider verification
router.get("/verifications/pending", getPendingVerifications);
router.patch("/verifications/:providerId/approve", approveProvider);
router.patch("/verifications/:providerId/reject", rejectProvider);

// User management
router.get("/users", getAllUsers);
router.get("/users/:userId", getUserById);
router.patch("/users/:userId/deactivate", deactivateUser);
router.patch("/users/:userId/reactivate", reactivateUser);

// Content moderation
router.get("/reports", getReports);
router.patch("/reports/:reportId/status", updateReportStatus);

module.exports = router;
