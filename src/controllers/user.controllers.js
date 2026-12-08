const User = require("../models/user.models");

// Get currently logged-in user's profile
const getMe = async (req, res) => {
  try {
    const user = await User.findById(req.user._id).select(
      "-password -emailVerificationToken -emailVerificationExpires -passwordResetToken -passwordResetExpires"
    );

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Profile retrieved successfully.",
      data: {
        user,
      },
    });
  } catch (error) {
    console.error("Get profile error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve profile.",
    });
  }
};

module.exports = {
  getMe,
};
