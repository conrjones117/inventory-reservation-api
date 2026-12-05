
const crypto = require("crypto");
const pool = require("./db");
const ApiError = require("./api-error");
const { classifyDatabaseError } = require("./db-error");

// Shared mock inventory used by both API paths
const inventory = {
  "ABC-123": { quantity: 50 },
  "XYZ-456": { quantity: 25 },
  "LMN-789": { quantity: 0 },
  "TEST-001": { quantity: 5 },
  "TEST-CONCURRENT": { quantity: 5 },
  "TEST-IDEMPOTENT": { quantity: 10 }
};

async function createReservation({
  sku,
  quantity,
  idempotencyKey
}) {
  if (typeof sku !== "string" || sku.trim() === "") {
    throw new ApiError(400, "INVALID_SKU", "SKU is required.");
  }

  if (!Number.isInteger(quantity) || quantity <= 0) {
    throw new ApiError(
      400,
      "INVALID_QUANTITY",
      "Quantity must be a positive integer."
    );
  }

  if (
    typeof idempotencyKey !== "string" ||
    !/^[a-zA-Z0-9_-]{8,100}$/.test(idempotencyKey)
  ) {
    throw new ApiError(
      400,
      "INVALID_IDEMPOTENCY_KEY",
      "A valid Idempotency-Key is required."
    );
  }

  const normalizedSku = sku.trim();
  const item = inventory[normalizedSku];

  if (!item) {
    throw new ApiError(404, "SKU_NOT_FOUND", "SKU not found.");
  }

  const fingerprint = crypto
    .createHash("sha256")
    .update(JSON.stringify({
      sku: normalizedSku,
      quantity
    }))
    .digest("hex");

  let client;

  try {
    client = await pool.connect();

    await client.query("BEGIN");

    // Lock the idempotency key
    await client.query(
      "SELECT pg_advisory_xact_lock(42002, hashtext($1))",
      [idempotencyKey]
    );

    const existing = await client.query(
      `SELECT
         reservation_id,
         sku,
         quantity,
         status,
         created_at,
         request_fingerprint
       FROM reservations
       WHERE idempotency_key = $1`,
      [idempotencyKey]
    );

    if (existing.rows.length > 0) {
      const reservation = existing.rows[0];

      if (reservation.request_fingerprint !== fingerprint) {
        await client.query("ROLLBACK");

        throw new ApiError(
          409,
          "IDEMPOTENCY_KEY_CONFLICT",
          "Idempotency key was already used for different data."
        );
      }

      await client.query("COMMIT");

      return {
        statusCode: 200,
        body: {
          reservationId: reservation.reservation_id,
          sku: reservation.sku,
          quantity: reservation.quantity,
          status: reservation.status,
          createdAt: reservation.created_at,
          idempotentReplay: true
        }
      };
    }

    // Lock inventory for this SKU
    await client.query(
      "SELECT pg_advisory_xact_lock(42001, hashtext($1))",
      [normalizedSku]
    );

    const reservedResult = await client.query(
      `SELECT COALESCE(SUM(quantity), 0) AS reserved
       FROM reservations
       WHERE sku = $1
         AND status = 'reserved'`,
      [normalizedSku]
    );

    const reserved = Number(reservedResult.rows[0].reserved);
    const available = item.quantity - reserved;

    if (quantity > available) {
      await client.query("ROLLBACK");

      throw new ApiError(
        409,
        "INSUFFICIENT_INVENTORY",
        `Only ${available} units available.`
      );
    }

    const inserted = await client.query(
      `INSERT INTO reservations (
         sku,
         quantity,
         status,
         idempotency_key,
         request_fingerprint
       )
       VALUES ($1, $2, 'reserved', $3, $4)
       RETURNING
         reservation_id,
         sku,
         quantity,
         status,
         created_at`,
      [
        normalizedSku,
        quantity,
        idempotencyKey,
        fingerprint
      ]
    );

    await client.query("COMMIT");

    const reservation = inserted.rows[0];

    return {
      statusCode: 201,
      body: {
        reservationId: reservation.reservation_id,
        sku: reservation.sku,
        quantity: reservation.quantity,
        status: reservation.status,
        createdAt: reservation.created_at,
        idempotentReplay: false
      }
    };

  } catch (error) {
    if (client) {
      try {
        await client.query("ROLLBACK");
      } catch (_) {
        // Preserve original error
      }
    }

    if (error instanceof ApiError) {
      throw error;
    }

    throw classifyDatabaseError(error);

  } finally {
    if (client) {
      client.release();
    }
  }
}

module.exports = {
  createReservation,
  inventory
};
