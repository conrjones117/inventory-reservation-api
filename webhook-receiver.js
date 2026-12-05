
require("dotenv").config();

const express = require("express");
const pool = require("./db");
const { verifyWebhook } = require("./webhook-signature");

const app = express();
const PORT = 4000;

// Preserve the raw request body for HMAC verification.
app.use(express.raw({ type: "application/json" }));

app.get("/health", (req, res) => {
  res.status(200).json({
    status: "ok",
    service: "webhook-receiver"
  });
});

app.post("/webhooks/reservations", async (req, res) => {
  const secret = process.env.WEBHOOK_SECRET;

  if (!secret) {
    return res.status(503).json({
      error: "Webhook secret is not configured."
    });
  }

  const timestamp = req.get("X-Webhook-Timestamp");
  const signature = req.get("X-Webhook-Signature");

  const rawBody = req.body.toString("utf8");

  if (!verifyWebhook(
    rawBody,
    timestamp,
    signature,
    secret
  )) {
    return res.status(401).json({
      error: "Invalid webhook signature."
    });
  }

  let event;

  try {
    event = JSON.parse(rawBody);
  } catch {
    return res.status(400).json({
      error: "Invalid JSON payload."
    });
  }

  if (
    !event ||
    typeof event.eventId !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(event.eventId) ||
    !["reservation.completed", "reservation.failed"]
      .includes(event.eventType) ||
    !Number.isSafeInteger(event.jobId) ||
    event.jobId <= 0 ||
    !event.data ||
    typeof event.data !== "object" ||
    Array.isArray(event.data)
  ) {
    return res.status(400).json({
      error: "Invalid webhook event."
    });
  }

  try {
    const result = await pool.query(
      `INSERT INTO webhook_inbox
         (event_id, event_type, payload)
       VALUES ($1, $2, $3)
       ON CONFLICT (event_id) DO NOTHING
       RETURNING event_id`,
      [
        event.eventId,
        event.eventType,
        JSON.stringify(event)
      ]
    );

    const duplicate = result.rows.length === 0;

    if (duplicate) {
      console.log(
        `Duplicate webhook ignored: ${event.eventId}`
      );
    } else {
      console.log(
        `Webhook accepted: ${event.eventType}`,
        `Job ${event.jobId}`
      );
    }

    return res.status(200).json({
      received: true,
      eventId: event.eventId,
      duplicate
    });

  } catch (error) {
    console.error("Webhook storage error:", error.message);

    return res.status(503).json({
      error: "Unable to persist webhook event."
    });
  }
});

app.listen(PORT, () => {
  console.log(`Webhook receiver running on port ${PORT}`);
});
