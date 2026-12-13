const crypto = require("crypto");

const legacySecret = process.env.JWT_SECRET;

const deriveSecret = (purpose) =>
  crypto
    .createHmac("sha256", legacySecret)
    .update(`whosabi:${purpose}`)
    .digest("hex");

const accessSecret =
  process.env.JWT_ACCESS_SECRET ||
  (legacySecret ? deriveSecret("access") : undefined);
const refreshSecret =
  process.env.JWT_REFRESH_SECRET ||
  (legacySecret ? deriveSecret("refresh") : undefined);

if (!accessSecret || !refreshSecret) {
  throw new Error(
    "JWT secrets are missing. Set JWT_ACCESS_SECRET and JWT_REFRESH_SECRET, or configure the legacy JWT_SECRET.",
  );
}

module.exports = { accessSecret, refreshSecret };
