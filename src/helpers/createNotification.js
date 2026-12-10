const Notification = require("../models/notification.models");

const createNotification = async ({
  recipient,
  title,
  message,
  type,
  relatedBooking = null,
}) => {
  try {
    if (!recipient) {
      console.error("Notification recipient is missing.");
      return null;
    }

    return await Notification.create({
      recipient,
      title,
      message,
      type,
      relatedBooking,
    });
  } catch (error) {
    // A notification failure should not cancel the main action.
    console.error("Notification creation failed:", error.message);
    return null;
  }
};

module.exports = createNotification;
