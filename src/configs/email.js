
const nodemailer = require("nodemailer");

const transporter = nodemailer.createTransport({
  host: "smtp.gmail.com",
  port: 465,
  secure: true,

  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },

  connectionTimeout: 15000,
  greetingTimeout: 15000,
  socketTimeout: 20000,
});

const verifyEmailConnection = async () => {
  try {
    await transporter.verify();
    console.log("Email service connected successfully");
  } catch (error) {
    console.error("Email service connection failed:", error);
  }
};

module.exports = {
  transporter,
  verifyEmailConnection,
};
