const express = require("express");
const router = express.Router();

const { submitVerification, getMyVerificationStatus } = require("../controllers/verification.controllers");
const { protect } = require("../middlewares/auth");
const identityUpload = require("../middlewares/identityUpload");

const handleIdentityUpload = (req, res, next) => {
  identityUpload.single("document")(req, res, (error) => {
    if (error) {
      return res.status(400).json({
        success: false,
        message: error.message,
      });
    }

    next();
  });
};

router.post("/submit", protect, handleIdentityUpload, submitVerification);
router.get("/my-status", protect, getMyVerificationStatus);

module.exports = router;
