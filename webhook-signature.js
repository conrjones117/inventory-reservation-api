
const crypto = require("crypto");

function signWebhook(rawBody, timestamp, secret) {
  return crypto
    .createHmac("sha256", secret)
    .update(`${timestamp}.${rawBody}`, "utf8")
    .digest("hex");
}

function verifyWebhook(rawBody, timestamp, signature, secret) {
  if (
    typeof timestamp !== "string" ||
    typeof signature !== "string" ||
    !/^[a-f0-9]{64}$/i.test(signature)
  ) {
    return false;
  }

  const timestampSeconds = Number(timestamp);

  if (
    !Number.isSafeInteger(timestampSeconds) ||
    Math.abs(Date.now() / 1000 - timestampSeconds) > 300
  ) {
    return false;
  }

  const expectedSignature = signWebhook(
    rawBody,
    timestamp,
    secret
  );

  return crypto.timingSafeEqual(
    Buffer.from(expectedSignature, "hex"),
    Buffer.from(signature, "hex")
  );
}

module.exports = {
  signWebhook,
  verifyWebhook
};