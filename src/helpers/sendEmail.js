
const { transporter } = require("../configs/email");
const ejs = require("ejs");
const path = require("path");

const sendEmail = async ({ to, subject, template, data }) => {
  try {
    const templatePath = path.join(
      __dirname,
      "../templates/emails",
      template
    );

    const html = await ejs.renderFile(templatePath, data);

    const info = await transporter.sendMail({
      from: process.env.EMAIL_FROM,
      to,
      subject,
      html,
    });

    console.log("Email sent:", info.messageId);

    return info;
  } catch (error) {
    console.error("Email sending failed:", error.message);
    throw new Error("Unable to send email");
  }
};

module.exports = sendEmail;
