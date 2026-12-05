
require("dotenv").config();

const pool = require("./db");
const { sendWebhook } = require("./webhook-sender");

const POLL_INTERVAL_MS = 2000;
const MAX_ATTEMPTS = 5;

let shuttingDown = false;

function calculateRetryDelay(attemptCount) {
  const baseDelaySeconds = 5;
  const maxDelaySeconds = 60;

  return Math.min(
    baseDelaySeconds * Math.pow(2, attemptCount - 1),
    maxDelaySeconds
  );
}


async function claimNextEvent() {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const result = await client.query(
      `SELECT event_id, payload, attempt_count
       FROM webhook_outbox
       WHERE (
           status = 'pending'
           AND next_attempt_at <= CURRENT_TIMESTAMP
       )
       OR (
           status = 'delivering'
           AND claimed_at < CURRENT_TIMESTAMP - INTERVAL '30 seconds'
       )
       ORDER BY next_attempt_at, created_at
       FOR UPDATE SKIP LOCKED
       LIMIT 1`
    );

    if (result.rows.length === 0) {
      await client.query("COMMIT");
      return null;
    }

    const event = result.rows[0];

    await client.query(
      `UPDATE webhook_outbox
       SET status = 'delivering',
           claimed_at = CURRENT_TIMESTAMP,
           attempt_count = attempt_count + 1
       WHERE event_id = $1`,
      [event.event_id]
    );

    await client.query("COMMIT");

    return {
      ...event,
      attempt_count: event.attempt_count + 1
    };

  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}


async function processEvent(event) {
  try {
    await sendWebhook(event.payload);

    await pool.query(
      `UPDATE webhook_outbox
       SET status = 'delivered',
           delivered_at = CURRENT_TIMESTAMP,
           last_error = NULL
       WHERE event_id = $1`,
      [event.event_id]
    );

    console.log(
      `Event ${event.event_id} delivered successfully.`
    );

  } catch (error) {
    const attempts = event.attempt_count;
    const permanentlyFailed = attempts >= MAX_ATTEMPTS;

    const retryDelay = calculateRetryDelay(attempts);

    await pool.query(
      `UPDATE webhook_outbox
       SET status = $1,
           last_error = $2,
           next_attempt_at =
             CURRENT_TIMESTAMP + ($3 * INTERVAL '1 second')
       WHERE event_id = $4`,
      [
        permanentlyFailed ? "failed" : "pending",
        error.message,
        retryDelay,
        event.event_id
      ]
    );

    console.error(
      `Webhook attempt ${attempts}/${MAX_ATTEMPTS} failed:`,
      error.message
    );

    if (!permanentlyFailed) {
      console.log(
        `Retry scheduled in ${retryDelay} seconds.`
      );
    } else {
      console.error(
        `Event ${event.event_id} exhausted all retries.`
      );
    }
  }
}

async function runDeliveryWorker() {
  console.log("Webhook delivery worker started.");

  while (!shuttingDown) {
    try {
      const event = await claimNextEvent();

      if (event) {
        await processEvent(event);
      } else {
        await new Promise(resolve =>
          setTimeout(resolve, POLL_INTERVAL_MS)
        );
      }

    } catch (error) {
      console.error("Delivery worker error:", error.message);

      await new Promise(resolve =>
        setTimeout(resolve, POLL_INTERVAL_MS)
      );
    }
  }

  await pool.end();
  console.log("Webhook delivery worker stopped.");
}

process.on("SIGINT", () => {
  shuttingDown = true;
});

process.on("SIGTERM", () => {
  shuttingDown = true;
});

runDeliveryWorker();