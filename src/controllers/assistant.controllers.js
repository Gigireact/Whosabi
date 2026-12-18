const askAssistant = require("../helpers/askAssistant");

const chatWithAssistant = async (req, res) => {
  try {
    const { message, filters = null } = req.body;

    // Validate the message
    if (typeof message !== "string" || !message.trim()) {
      return res.status(400).json({
        success: false,
        message: "Please provide a valid message.",
      });
    }

    // Filters must be an object or null
    if (
      filters !== null &&
      (typeof filters !== "object" || Array.isArray(filters))
    ) {
      return res.status(400).json({
        success: false,
        message: "Filters must be an object or null.",
      });
    }

    const assistantResponse = await askAssistant(message, filters);

    // Return Sabi's response without changing its structure
    return res.status(200).json(assistantResponse);
  } catch (error) {
    console.error("Assistant error:", error.message);

    return res.status(error.statusCode || 500).json({
      success: false,
      message:
        error.statusCode === 504
          ? "The assistant is taking too long to respond. Please try again."
          : error.statusCode === 503
            ? "The assistant is currently unavailable. Please try again later."
            : error.statusCode === 502
              ? "The assistant could not process your request."
              : "Something went wrong while contacting the assistant.",
    });
  }
};

module.exports = { chatWithAssistant };