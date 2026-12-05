const jwt = require("jsonwebtoken");
const crypto = require("node:crypto");
const express = require("express");
const pool = require("./db");
const requireAuth = require("./auth");
const requireJwtAuth = require("./jwt-auth");
const reservationLimiter = require("./rate-limit");
const ApiError = require("./api-error");
const errorHandler = require("./error-handler");
const classifyDatabaseError = require("./db-error");
const requestLogger = require("./request-logger");

const app = express();
// Middleware
app.use(requestLogger);
app.use(express.json());
app.use(express.urlencoded({ extended: false }));

// HEALTH CHECK ENDPOINT
app.get("/health", (req, res) => {
  return res.status(200).json({
    status: "ok",
    service: "inventory-api",
    timestamp: new Date().toISOString()
  });
});
const port = 3000;

// =====================================
// MOCK INVENTORY DATA
// =====================================

const {
  createReservation,
  inventory
} = require("./reservation-service");
// =====================================
// ENDPOINT 1: GET INVENTORY
// =====================================

app.get("/api/inventory/:sku", (req, res) => {
  const sku = req.params.sku;

  const item = inventory[sku];

  if (!item) {
    return res.status(404).json({
      error: "Product not found"
    });
  }

  res.status(200).json({
    sku: sku,
    quantity: item.quantity
  });
});

// =====================================
// ENDPOINT 2: CHECK PRODUCT AVAILABILITY
// =====================================

app.get("/api/product-check/:sku", async (req, res) => {
  try {
    const sku = req.params.sku;

    // Call our existing inventory API
    const response = await fetch(
      `http://localhost:3000/api/inventory/${encodeURIComponent(sku)}`
    );

    // Handle unsuccessful responses
    if (!response.ok) {
      return res.status(response.status).json({
        error: "Could not retrieve inventory"
      });
    }

    // Convert the API response into JSON
    const inventoryData = await response.json();

    // Return the transformed data
    res.status(200).json({
      sku: inventoryData.sku,
      quantity: inventoryData.quantity,
      inStock: inventoryData.quantity > 0
    });

  } catch (error) {
    console.error("Product check failed:", error);

    res.status(500).json({
      error: "An error occurred while checking inventory",
      details: error.message
    });
  }
});

 // =====================================
 // ENDPOINT 3: EXTERNAL API INTEGRATION
 // =====================================

app.get("/api/external-todo/:id", async (req, res) => {
  try {
    const id = Number(req.params.id);

    // Validate the incoming ID
    if (!Number.isInteger(id) || id < 1) {
      return res.status(400).json({
        error: "Todo ID must be a positive integer"
      });
    }

    // Make a GET request to an external API
    const response = await fetch(
      `https://jsonplaceholder.typicode.com/todos/${id}`
    );

    // Check whether the external request succeeded
    if (!response.ok) {
      return res.status(response.status).json({
        error: "External API request failed"
      });
    }

    // Convert the external response into a JavaScript object
    const todo = await response.json();

    // Transform the response for our own API consumers
    res.status(200).json({
      id: todo.id,
      title: todo.title,
      completed: todo.completed
    });

  } catch (error) {
    console.error("External API error:", error);

    res.status(502).json({
      error: "Could not reach the external API"
    });
  }
});

app.post("/oauth/token", (req, res) => {
  const {
    grant_type: grantType,
    client_id: clientId,
    client_secret: clientSecret
  } = req.body ?? {};

  if (grantType !== "client_credentials") {
    return res.status(400).json({
      error: "unsupported_grant_type"
    });
  }

  const expectedId = process.env.OAUTH_CLIENT_ID;
  const expectedSecret = process.env.OAUTH_CLIENT_SECRET;
  const signingSecret = process.env.JWT_SECRET;

  if (!expectedId || !expectedSecret || !signingSecret) {
    console.error("OAuth configuration is missing");
    return res.status(500).json({
      error: "server_error"
    });
  }

  function safeEqual(a, b) {
    if (typeof a !== "string" || typeof b !== "string") {
      return false;
    }

    const aBuffer = Buffer.from(a);
    const bBuffer = Buffer.from(b);

    return aBuffer.length === bBuffer.length &&
      crypto.timingSafeEqual(aBuffer, bBuffer);
  }

  if (
    !safeEqual(clientId, expectedId) ||
    !safeEqual(clientSecret, expectedSecret)
  ) {
    return res.status(401).json({
      error: "invalid_client"
    });
  }

  const accessToken = jwt.sign(
    { scope: "reservations:create" },
    signingSecret,
    {
      algorithm: "HS256",
      subject: clientId,
      issuer: "inventory-api-auth",
      audience: "inventory-api",
      expiresIn: "15m"
    }
  );

  return res.status(200).json({
    access_token: accessToken,
    token_type: "Bearer",
    expires_in: 900,
    scope: "reservations:create"
  });
});

// ASYNCHRONOUS JOB SUBMISSION
app.post("/api/jobs", requireJwtAuth, async (req, res, next) => {
  try {
    const { sku, quantity } = req.body || {};

    // Validate SKU
    if (typeof sku !== "string" || sku.trim() === "") {
      throw new ApiError(
        400,
        "INVALID_SKU",
        "SKU must be a non-empty string."
      );
    }

    // Validate quantity
    if (!Number.isInteger(quantity) || quantity <= 0) {
      throw new ApiError(
        400,
        "INVALID_QUANTITY",
        "Quantity must be a positive integer."
      );
    }

    // Create the job payload
    const payload = {
      sku: sku.trim(),
      quantity
    };

    // Insert the job into PostgreSQL
    const result = await pool.query(
      `INSERT INTO jobs (
         job_type,
         status,
         payload
       )
       VALUES ($1, $2, $3)
       RETURNING
         job_id,
         job_type,
         status,
         created_at`,
      [
        "create_reservation",
        "pending",
        JSON.stringify(payload)
      ]
    );

    const job = result.rows[0];

    // Return an acknowledgment, not a completed reservation
    return res
      .status(202)
      .set("Location", `/api/jobs/${job.job_id}`)
      .json({
        jobId: job.job_id,
        jobType: job.job_type,
        status: job.status,
        statusUrl: `/api/jobs/${job.job_id}`,
        createdAt: job.created_at
      });

  } catch (error) {
    next(classifyDatabaseError(error));
  }
});

// RETRIEVE ASYNCHRONOUS JOB STATUS
app.get("/api/jobs/:id", requireJwtAuth, async (req, res, next) => {
  try {
    const jobId = Number(req.params.id);

    // Validate job ID
    if (!Number.isSafeInteger(jobId) || jobId <= 0) {
      throw new ApiError(
        400,
        "INVALID_JOB_ID",
        "Job ID must be a positive integer."
      );
    }

    const result = await pool.query(
      `SELECT
         job_id,
         job_type,
         status,
         payload,
         result,
         error_message,
         created_at,
         started_at,
         completed_at
       FROM jobs
       WHERE job_id = $1`,
      [jobId]
    );

    if (result.rows.length === 0) {
      throw new ApiError(
        404,
        "JOB_NOT_FOUND",
        "No job exists with the provided ID."
      );
    }

    const job = result.rows[0];

    return res.status(200).json({
      jobId: job.job_id,
      jobType: job.job_type,
      status: job.status,
      payload: job.payload,
      result: job.result,
      errorMessage: job.error_message,
      createdAt: job.created_at,
      startedAt: job.started_at,
      completedAt: job.completed_at
    });

  } catch (error) {
    if (error instanceof ApiError) {
      return next(error);
    }

    next(classifyDatabaseError(error));
  }
});

app.post(
  "/api/reservations",
  requireJwtAuth,
  reservationLimiter,
  async (req, res, next) => {
    try {
      const { sku, quantity } = req.body || {};

      const idempotencyKey = req.get("Idempotency-Key");

      const result = await createReservation({
        sku,
        quantity,
        idempotencyKey
      });

      return res
        .status(result.statusCode)
        .json(result.body);

    } catch (error) {
      next(error);
    }
  }
);

app.get("/api/reservations/:id", async (req, res) => {
  try {
    const reservationId = Number(req.params.id);

    // Validate reservation ID
    if (!Number.isSafeInteger(reservationId) || reservationId <= 0) {
      return res.status(400).json({
        error: "Invalid reservation ID"
      });
    }

    // Retrieve reservation from PostgreSQL
    const result = await pool.query(
      `SELECT reservation_id, sku, quantity, status, created_at
       FROM reservations
       WHERE reservation_id = $1`,
      [reservationId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        error: "Reservation not found"
      });
    }

    const reservation = result.rows[0];

    return res.status(200).json({
      reservationId: reservation.reservation_id,
      sku: reservation.sku,
      quantity: reservation.quantity,
      status: reservation.status,
      createdAt: reservation.created_at
    });

  } catch (error) {
    console.error("Reservation lookup failed:", error.message);

    return res.status(500).json({
      error: "Failed to retrieve reservation"
    });
  }
});
// =====================================
// CENTRALIZED ERROR HANDLING
// =====================================

app.use(errorHandler);


// =====================================
// START SERVER
// =====================================

app.listen(port, () => {
  console.log(`Server running on port ${port}`);
});

