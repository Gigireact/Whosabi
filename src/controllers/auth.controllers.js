const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const User = require("../models/user.models");
const sendEmail = require("../helpers/sendEmail");
const RefreshToken = require("../models/refreshToken.models");
const { accessSecret, refreshSecret } = require("../configs/jwt");

// Generate a cryptographically secure 6-digit OTP
const generateOtp = () => {
  return crypto.randomInt(100000, 1000000).toString();
};

// Hash OTP using HMAC so a database leak does not expose
// easily guessable six-digit OTP hashes.
const hashOtp = (otp) => {
  return crypto
    .createHmac("sha256", accessSecret)
    .update(`whosabi-email-verification:${otp}`)
    .digest("hex");
};

// Register a new user
const register = async (req, res) => {
  try {
    const { firstName, lastName, email, password, phone } = req.body;

    const existingUser = await User.findOne({ email });

    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: "An account with this email already exists",
      });
    }

    const otp = generateOtp();
    const hashedOtp = hashOtp(otp);
    const now = new Date();

    const user = await User.create({
      firstName,
      lastName,
      email,
      password,
      phone: phone || undefined,

      isEmailVerified: false,
      isPhoneVerified: false,

      emailVerificationOtp: hashedOtp,
      emailVerificationOtpExpires: new Date(
        now.getTime() + 10 * 60 * 1000
      ),

      emailVerificationAttempts: 0,
      emailVerificationLastSentAt: now,
      emailVerificationResendCount: 1,
      emailVerificationResendWindowStart: now,
    });

    try {
      await sendEmail({
        to: user.email,
        subject: "Your WhoSabi verification code",
        template: "emailVerificationOtp.ejs",
        data: {
          firstName: user.firstName,
          otp,
          expiresInMinutes: 10,
        },
      });
    } catch (emailError) {
      await User.findByIdAndDelete(user._id);

      return res.status(500).json({
        success: false,
        message: "Verification email could not be sent. Please try again.",
      });
    }

    return res.status(201).json({
      success: true,
      message:
        "Registration successful. Please check your email for your verification code.",
    });
  } catch (error) {
    console.error("Registration error:", error);

    return res.status(500).json({
      success: false,
      message: "Something went wrong during registration",
    });
  }
};

// Verify user email
const verifyEmail = async (req, res) => {
  try {
    const { email, otp } = req.body;

    if (!email || !otp) {
      return res.status(400).json({
        success: false,
        message: "Email and verification code are required.",
      });
    }

    const user = await User.findOne({ email }).select(
      "+emailVerificationOtp " +
      "+emailVerificationOtpExpires " +
      "+emailVerificationAttempts"
    );

    if (!user) {
      return res.status(400).json({
        success: false,
        message: "Invalid email or verification code.",
      });
    }

    if (user.isEmailVerified) {
      return res.status(200).json({
        success: true,
        message: "Your email is already verified.",
      });
    }

    if (
      !user.emailVerificationOtp ||
      !user.emailVerificationOtpExpires ||
      user.emailVerificationOtpExpires <= new Date()
    ) {
      return res.status(400).json({
        success: false,
        message: "Your verification code has expired. Please request a new one.",
      });
    }

    if (user.emailVerificationAttempts >= 5) {
      return res.status(429).json({
        success: false,
        message: "Too many incorrect attempts. Please request a new code.",
      });
    }

    const hashedOtp = hashOtp(otp);

    if (hashedOtp !== user.emailVerificationOtp) {
      user.emailVerificationAttempts += 1;

      if (user.emailVerificationAttempts >= 5) {
        user.emailVerificationOtp = undefined;
        user.emailVerificationOtpExpires = undefined;
      }

      await user.save();

      return res.status(400).json({
        success: false,
        message:
          user.emailVerificationAttempts >= 5
            ? "Too many incorrect attempts. Please request a new code."
            : "Incorrect verification code.",
        attemptsRemaining: Math.max(
          0,
          5 - user.emailVerificationAttempts
        ),
      });
    }

    user.isEmailVerified = true;

    user.emailVerificationOtp = undefined;
    user.emailVerificationOtpExpires = undefined;
    user.emailVerificationAttempts = 0;
    user.emailVerificationLastSentAt = undefined;

    await user.save();

    return res.status(200).json({
      success: true,
      message: "Your email has been verified successfully. You can now log in.",
    });
  } catch (error) {
    console.error("Email verification error:", error);

    return res.status(500).json({
      success: false,
      message: "Something went wrong while verifying your email.",
    });
  }
};

// Login user
const login = async (req, res) => {
  try {
    const { email, password } = req.body;

    // Find user and explicitly retrieve password
    const user = await User.findOne({ email }).select("+password");

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password",
      });
    }

    // Check account status
    if (!user.isActive) {
      return res.status(403).json({
        success: false,
        message: "Your account has been deactivated",
      });
    }

    // Check email verification
    if (!user.isEmailVerified) {
      return res.status(403).json({
        success: false,
        message: "Please verify your email before logging in",
      });
    }

    // Compare passwords
    const isPasswordValid = await user.comparePassword(password);

    if (!isPasswordValid) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password",
      });
    }

    // Generate access token
    const accessToken = jwt.sign(
      {
        id: user._id,
        role: user.role,
      },
      accessSecret,
      {
        expiresIn: process.env.JWT_ACCESS_EXPIRES || "15m",
      },
    );

    // Generate refresh token
    const refreshToken = jwt.sign(
      {
        id: user._id,
      },
      refreshSecret,
      {
        expiresIn: process.env.JWT_REFRESH_EXPIRES || "7d",
      },
    );

    // Hash refresh token before storing it
    const tokenHash = crypto
      .createHash("sha256")
      .update(refreshToken)
      .digest("hex");

    // Decode token to get its expiry date
    const decodedToken = jwt.decode(refreshToken);

    // Save refresh token in database
    await RefreshToken.create({
      user: user._id,
      tokenHash,
      expiresAt: new Date(decodedToken.exp * 1000),
    });

    // Update last login
    user.lastLogin = new Date();
    await user.save();

    return res.status(200).json({
      success: true,
      message: "Login successful",
      data: {
        user: {
          id: user._id,
          firstName: user.firstName,
          lastName: user.lastName,
          email: user.email,
          role: user.role,
          profileImage: user.profileImage,
        },
        accessToken,
        refreshToken,
      },
    });
  } catch (error) {
    console.error("Login error:", error);

    return res.status(500).json({
      success: false,
      message: "Something went wrong during login",
    });
  }
};


const refreshAccessToken = async (req, res) => {
  try {
    const { refreshToken } = req.body;

    if (!refreshToken) {
      return res.status(400).json({
        success: false,
        message: "Refresh token is required.",
      });
    }

    // Verify the refresh token
    let decoded;

    try {
      decoded = jwt.verify(
        refreshToken,
        refreshSecret
      );
    } catch (error) {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired refresh token.",
      });
    }

    // Hash the submitted token to find its database record
    const tokenHash = crypto
      .createHash("sha256")
      .update(refreshToken)
      .digest("hex");

    const storedToken = await RefreshToken.findOne({ tokenHash });

    if (!storedToken) {
      return res.status(401).json({
        success: false,
        message: "Refresh token is not recognized.",
      });
    }

    // Detect reuse of a previously revoked token
    if (storedToken.revokedAt) {
      await RefreshToken.updateMany(
        { user: storedToken.user, revokedAt: null },
        { revokedAt: new Date() }
      );

      return res.status(401).json({
        success: false,
        message: "Refresh token reuse detected. Please log in again.",
      });
    }

    if (storedToken.expiresAt <= new Date()) {
      return res.status(401).json({
        success: false,
        message: "Refresh token has expired. Please log in again.",
      });
    }

    // Confirm token belongs to an active user
    const user = await User.findById(decoded.id);

    if (!user || !user.isActive || !user.isEmailVerified) {
      return res.status(401).json({
        success: false,
        message: "User account is unavailable. Please log in again.",
      });
    }

    // Generate new access token
    const newAccessToken = jwt.sign(
      {
        id: user._id,
        role: user.role,
      },
      accessSecret,
      {
        expiresIn: process.env.JWT_ACCESS_EXPIRES || "15m",
      }
    );

    // Generate new refresh token
    const newRefreshToken = jwt.sign(
      {
        id: user._id,
      },
      refreshSecret,
      {
        expiresIn: process.env.JWT_REFRESH_EXPIRES || "7d",
      }
    );

    const newTokenHash = crypto
      .createHash("sha256")
      .update(newRefreshToken)
      .digest("hex");

    const decodedNewToken = jwt.decode(newRefreshToken);

    // Atomically revoke the old token.
    // This prevents two simultaneous requests from rotating it twice.
    const revokedToken = await RefreshToken.findOneAndUpdate(
      {
        _id: storedToken._id,
        revokedAt: null,
        expiresAt: { $gt: new Date() },
      },
      {
        revokedAt: new Date(),
        replacedByToken: newTokenHash,
      },
      { new: true }
    );

    if (!revokedToken) {
      return res.status(401).json({
        success: false,
        message: "Refresh token has already been used. Please log in again.",
      });
    }

    // Store the replacement refresh token
    await RefreshToken.create({
      user: user._id,
      tokenHash: newTokenHash,
      expiresAt: new Date(decodedNewToken.exp * 1000),
    });

    return res.status(200).json({
      success: true,
      message: "Access token refreshed successfully.",
      data: {
        accessToken: newAccessToken,
        refreshToken: newRefreshToken,
      },
    });
  } catch (error) {
    console.error("Refresh token error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to refresh token.",
    });
  }
};


const logout = async (req, res) => {
  try {
    const { refreshToken } = req.body;

    if (!refreshToken) {
      return res.status(400).json({
        success: false,
        message: "Refresh token is required.",
      });
    }

    // Hash the refresh token to find its database record
    const tokenHash = crypto
      .createHash("sha256")
      .update(refreshToken)
      .digest("hex");

    // Revoke this particular session
    const storedToken = await RefreshToken.findOneAndUpdate(
      {
        tokenHash,
        revokedAt: null,
      },
      {
        revokedAt: new Date(),
      }
    );

    return res.status(200).json({
      success: true,
      message: storedToken
        ? "Logged out successfully."
        : "You are already logged out.",
    });
  } catch (error) {
    console.error("Logout error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to log out.",
    });
  }
};


const forgotPassword = async (req, res) => {
  try {
    const { email } = req.body;

    // Always return a generic response to prevent email enumeration
    const genericResponse = {
      success: true,
      message:
        "If an account exists with this email, a password reset link will be sent.",
    };

    const user = await User.findOne({ email });

    if (!user || !user.isActive) {
      return res.status(200).json(genericResponse);
    }

    // Generate a secure reset token
    const resetToken = crypto.randomBytes(32).toString("hex");

    // Hash token before storing it
    const hashedToken = crypto
      .createHash("sha256")
      .update(resetToken)
      .digest("hex");

    // Save token with a 15-minute expiry
    user.passwordResetToken = hashedToken;
    user.passwordResetExpires = Date.now() + 15 * 60 * 1000;

    await user.save();

    // Create reset link
    const resetUrl =
      `${process.env.CLIENT_URL}/reset-password?token=${resetToken}`;

    try {
      await sendEmail({
        to: user.email,
        subject: "Reset your WhoSabi password",
        template: "passwordReset.ejs",
        data: {
          firstName: user.firstName,
          resetUrl,
        },
      });
    } catch (emailError) {
      // Clear the token if the email could not be sent
      user.passwordResetToken = undefined;
      user.passwordResetExpires = undefined;

      await user.save();

      throw emailError;
    }

    return res.status(200).json(genericResponse);
  } catch (error) {
    console.error("Forgot password error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to process password reset request.",
    });
  }
};


const resetPassword = async (req, res) => {
  try {
    const { token, password } = req.body;

    if (!token || !password) {
      return res.status(400).json({
        success: false,
        message: "Reset token and new password are required.",
      });
    }

    // Hash the token to compare with the stored hash
    const hashedToken = crypto
      .createHash("sha256")
      .update(token)
      .digest("hex");

    // Find user with a valid, unexpired reset token
    const user = await User.findOne({
      passwordResetToken: hashedToken,
      passwordResetExpires: { $gt: Date.now() },
    }).select(
      "+passwordResetToken +passwordResetExpires"
    );

    if (!user) {
      return res.status(400).json({
        success: false,
        message: "Invalid or expired password reset link.",
      });
    }

    // Update password
    user.password = password;

    // Clear reset token so it cannot be reused
    user.passwordResetToken = undefined;
    user.passwordResetExpires = undefined;

    await user.save();

    // Revoke all existing refresh tokens for security
    await RefreshToken.updateMany(
      {
        user: user._id,
        revokedAt: null,
      },
      {
        revokedAt: new Date(),
      }
    );

    return res.status(200).json({
      success: true,
      message: "Password reset successfully. Please log in with your new password.",
    });
  } catch (error) {
    console.error("Reset password error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to reset password.",
    });
  }
};


const resendVerificationEmail = async (req, res) => {
  try {
    const { email } = req.body;

    const genericResponse = {
      success: true,
      message:
        "If an unverified account exists with this email, a verification code will be sent.",
    };

    const user = await User.findOne({ email }).select(
      "+emailVerificationOtp " +
      "+emailVerificationOtpExpires " +
      "+emailVerificationAttempts " +
      "+emailVerificationLastSentAt " +
      "+emailVerificationResendCount " +
      "+emailVerificationResendWindowStart"
    );

    if (!user || user.isEmailVerified) {
      return res.status(200).json(genericResponse);
    }

    const now = new Date();
    const oneHour = 60 * 60 * 1000;
    const cooldown = 60 * 1000;

    let resendCount = user.emailVerificationResendCount || 0;
    let windowStart = user.emailVerificationResendWindowStart;

    // Reset resend counter after one hour
    if (!windowStart || now - windowStart >= oneHour) {
      resendCount = 0;
      windowStart = now;
    }

    // Enforce 60-second cooldown
    if (
      user.emailVerificationLastSentAt &&
      now - user.emailVerificationLastSentAt < cooldown
    ) {
      return res.status(200).json(genericResponse);
    }

    // Maximum five sends within one hour
    if (resendCount >= 5) {
      return res.status(200).json(genericResponse);
    }

    const otp = generateOtp();

    user.emailVerificationOtp = hashOtp(otp);
    user.emailVerificationOtpExpires = new Date(
      now.getTime() + 10 * 60 * 1000
    );

    user.emailVerificationAttempts = 0;
    user.emailVerificationLastSentAt = now;
    user.emailVerificationResendCount = resendCount + 1;
    user.emailVerificationResendWindowStart = windowStart;

    await user.save();

    try {
      await sendEmail({
        to: user.email,
        subject: "Your new WhoSabi verification code",
        template: "emailVerificationOtp.ejs",
        data: {
          firstName: user.firstName,
          otp,
          expiresInMinutes: 10,
        },
      });
    } catch (emailError) {
      user.emailVerificationOtp = undefined;
      user.emailVerificationOtpExpires = undefined;

      await user.save();

      throw emailError;
    }

    return res.status(200).json({
      success: true,
      message: "A new verification code has been sent to your email.",
    });
  } catch (error) {
    console.error("Resend verification error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to resend verification code. Please try again.",
    });
  }
};

module.exports = {
  register,
  verifyEmail,
  login,
  resendVerificationEmail,
  refreshAccessToken,
  logout,
  forgotPassword,
  resetPassword,
};
