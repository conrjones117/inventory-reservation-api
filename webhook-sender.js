
require("dotenv").config();

const { signWebhook } = require("./webhook-signature");

const WEBHOOK_URL =
  process.env.WEBHOOK_URL ||
  "http://localhost:4000/webhooks/reservations";

async function sendWebhook(event) {
  const secret = process.env.WEBHOOK_SECRET;

  if (!secret) {
    throw new Error("WEBHOOK_SECRET is not configured.");
  }

  const rawBody = JSON.stringify(event);
  const timestamp = Math.floor(Date.now() / 1000).toString();

  const signature = signWebhook(
    rawBody,
    timestamp,
    secret
  );

  console.log(
    `Sending webhook: ${event.eventType} (${event.eventId})`
  );

  const response = await fetch(WEBHOOK_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Webhook-Timestamp": timestamp,
      "X-Webhook-Signature": signature
    },
    body: rawBody,
    signal: AbortSignal.timeout(5000)
  });

  if (!response.ok) {
    throw new Error(
      `Webhook delivery failed with HTTP ${response.status}`
    );
  }

  console.log(
    `Webhook delivered: HTTP ${response.status}`
  );

  return {
    delivered: true,
    statusCode: response.status
  };
}

module.exports = { sendWebhook };
