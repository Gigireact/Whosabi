
const express = require("express");
const router = express.Router();

const {
  createPortfolioItem,
  getMyPortfolio,
  updatePortfolioItem,
  deletePortfolioItem,
  getProviderPortfolio,
} = require("../controllers/portfolio.controllers");

const { protect } = require("../middlewares/auth");
const upload = require("../middlewares/upload");

// Handle Multer errors cleanly
const handleImageUpload = (req, res, next) => {
  upload.single("image")(req, res, (error) => {
    if (error) {
      return res.status(400).json({
        success: false,
        message: error.message,
      });
    }

    next();
  });
};

// Create portfolio item
router.post("/", protect, handleImageUpload, createPortfolioItem);

// Get my portfolio
router.get("/my-portfolio", protect, getMyPortfolio);

// Public provider portfolio
router.get("/provider/:providerId", getProviderPortfolio);

// Update portfolio item (image is optional)
router.patch(
  "/:portfolioId",
  protect,
  handleImageUpload,
  updatePortfolioItem
);

// Delete portfolio item
router.delete("/:portfolioId", protect, deletePortfolioItem);

module.exports = router;
