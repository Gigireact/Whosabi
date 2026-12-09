const deletePortfolioItem = async (req, res) => {
  try {
    const { portfolioId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(portfolioId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid portfolio ID.",
      });
    }

    const provider = await Provider.findOne({
      user: req.user._id,
    });

    if (!provider) {
      return res.status(404).json({
        success: false,
        message: "Provider profile not found.",
      });
    }

    const portfolioItem = await Portfolio.findOneAndDelete({
      _id: portfolioId,
      provider: provider._id,
    });

    if (!portfolioItem) {
      return res.status(404).json({
        success: false,
        message: "Portfolio item not found.",
      });
    }

    // Delete the Cloudinary image if this record has one
    if (portfolioItem.cloudinaryPublicId) {
      try {
        await cloudinary.uploader.destroy(
          portfolioItem.cloudinaryPublicId
        );
      } catch (cleanupError) {
        console.error("Cloudinary deletion error:", cleanupError.message);
      }
    }

    return res.status(200).json({
      success: true,
      message: "Portfolio item deleted successfully.",
    });
  } catch (error) {
    console.error("Delete portfolio item error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to delete portfolio item.",
    });
  }
};
