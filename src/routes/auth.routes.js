const express = require("express");
const router = express.Router();

const {
  register,
  verifyEmail,
  login,
  resendVerificationEmail,
} = require("../controllers/auth.controllers");

const {
  registerValidator,
  loginValidator,
  resendVerificationValidator,
} = require("../validators/auth.validators");

const validate = require("../middlewares/validate");

// Register
router.post("/register", registerValidator, validate, register);

// Verify email
router.post("/verify-email", verifyEmail);

// Login
router.post("/login", loginValidator, validate, login);

router.post(
  "/resend-verification",
  resendVerificationValidator,
  validate,
  resendVerificationEmail
);

module.exports = router;