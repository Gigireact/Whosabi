const axios = require("axios");

const isTestModeConfigured = () =>
  process.env.PAYSTACK_MODE === "test" &&
  /^sk_test_[A-Za-z0-9]+$/.test(process.env.PAYSTACK_SECRET_KEY || "");

const paystack = axios.create({
  baseURL: "https://api.paystack.co",
  timeout: 15000,
  headers: {
    "Content-Type": "application/json",
  },
});

paystack.interceptors.request.use((config) => {
  if (!isTestModeConfigured()) {
    throw new Error(
      "Paystack requests are disabled unless test mode and a test secret key are configured."
    );
  }

  config.headers.Authorization = `Bearer ${process.env.PAYSTACK_SECRET_KEY}`;
  return config;
});

module.exports = {
  client: paystack,
  isTestModeConfigured,
};
