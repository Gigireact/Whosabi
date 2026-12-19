const express = require("express");
const router = express.Router();

const {
  register,
  verifyEmail,
  login,
  resendVerificationEmail,
  refreshAccessToken,
  logout,
  forgotPassword,
  resetPassword,
} = require("../controllers/auth.controllers");

const {
  registerValidator,
  loginValidator,
  resendVerificationValidator,
  forgotPasswordValidator,
  resetPasswordValidator,
  verifyEmailValidator,
} = require("../validators/auth.validators");

const validate = require("../middlewares/validate");

// Register
router.post("/register", registerValidator, validate, register);

// Verify email
router.post(
  "/verify-email",
  verifyEmailValidator,
  validate,
  verifyEmail
);
// Login
router.post("/login", loginValidator, validate, login);
router.post("/refresh-token", refreshAccessToken);
router.post("/logout", logout);
router.post(
  "/forgot-password",
  forgotPasswordValidator,
  validate,
  forgotPassword
);

router.post(
  "/resend-verification",
  resendVerificationValidator,
  validate,
  resendVerificationEmail
);
router.post(
  "/reset-password",
  resetPasswordValidator,
  validate,
  resetPassword
);

module.exports = router;