
require("dotenv").config();

const pool = require("./db");
const crypto = require("crypto");
const {
  createReservation
} = require("./reservation-service");

const POLL_INTERVAL_MS = 2000;

let shuttingDown = false;

// Claim one pending job safely
async function claimNextJob() {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const result = await client.query(
  `SELECT job_id, job_type, payload
   FROM jobs
   WHERE status = 'pending'
      OR (
        status = 'processing'
        AND started_at < CURRENT_TIMESTAMP - INTERVAL '60 seconds'
      )
   ORDER BY created_at, job_id
   FOR UPDATE SKIP LOCKED
   LIMIT 1`
);

    if (result.rows.length === 0) {
      await client.query("COMMIT");
      return null;
    }

    const job = result.rows[0];

    await client.query(
      `UPDATE jobs
       SET status = 'processing',
           started_at = CURRENT_TIMESTAMP
       WHERE job_id = $1`,
      [job.job_id]
    );

    await client.query("COMMIT");

    return job;

  } catch (error) {
    await client.query("ROLLBACK");
    throw error;

  } finally {
    client.release();
  }
}

// Process jobs

async function processJob(job) {
  console.log(`Processing job ${job.job_id}`);

  let eventType;
  let eventData;
  let jobStatus;
  let errorMessage = null;

  try {
    if (job.job_type !== "create_reservation") {
      throw new Error(
        `Unsupported job type: ${job.job_type}`
      );
    }

    const { sku, quantity } = job.payload;

    const result = await createReservation({
      sku,
      quantity,
      idempotencyKey: `async-job-${job.job_id}`
    });

    jobStatus = "completed";
    eventType = "reservation.completed";
    eventData = result.body;

  } catch (error) {
    // An ApiError represents an expected business rejection.
    // Unexpected infrastructure errors must not be treated
    // as proof that the reservation failed.
    if (
  error.name !== "ApiError" ||
  !Number.isInteger(error.status) ||
  error.status < 400 ||
  error.status >= 500
) {
  throw error;
}

    jobStatus = "failed";
    eventType = "reservation.failed";
    errorMessage = error.message;
    eventData = {
      error: error.message
    };
  }

  const event = {
    eventId: crypto.randomUUID(),
    eventType,
    jobId: job.job_id,
    timestamp: new Date().toISOString(),
    data: eventData
  };

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    await client.query(
      `UPDATE jobs
       SET status = $1,
           result = $2,
           error_message = $3,
           completed_at = CURRENT_TIMESTAMP
       WHERE job_id = $4`,
      [
        jobStatus,
        jobStatus === "completed"
          ? JSON.stringify(eventData)
          : null,
        errorMessage,
        job.job_id
      ]
    );

    await client.query(
      `INSERT INTO webhook_outbox
         (event_id, job_id, event_type, payload)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (job_id, event_type) DO NOTHING`,
      [
        event.eventId,
        job.job_id,
        eventType,
        JSON.stringify(event)
      ]
    );

    await client.query("COMMIT");

    console.log(
      `Job ${job.job_id} ${jobStatus}; webhook queued.`
    );

  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}


// Main worker loop
async function runWorker() {
  console.log("Background worker started.");

  while (!shuttingDown) {
    try {
      const job = await claimNextJob();

      if (job) {
        await processJob(job);
      } else {
        await new Promise(resolve =>
          setTimeout(resolve, POLL_INTERVAL_MS)
        );
      }

    } catch (error) {
      console.error("Worker error:", error.message);

      await new Promise(resolve =>
        setTimeout(resolve, POLL_INTERVAL_MS)
      );
    }
  }

  await pool.end();
  console.log("Background worker stopped.");
}

process.on("SIGINT", () => {
  shuttingDown = true;
});

process.on("SIGTERM", () => {
  shuttingDown = true;
});

runWorker();
