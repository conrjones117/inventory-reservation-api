
require("dotenv").config();

const crypto = require("crypto");

const BASE_URL = "http://localhost:3000";
const MAX_ATTEMPTS = 4;
const BASE_DELAY_MS = 1000;
const MAX_DELAY_MS = 8000;

// Wait for a specified number of milliseconds
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// Exponential backoff with full jitter
function calculateBackoff(attempt) {
  const maximumDelay = Math.min(
    MAX_DELAY_MS,
    BASE_DELAY_MS * 2 ** (attempt - 1)
  );

  return Math.floor(Math.random() * maximumDelay);
}

// Read Retry-After when the server provides it
function getRetryAfterMs(response) {
  const header = response.headers.get("retry-after");

  if (!header) return null;

  // Retry-After may be a number of seconds
  const seconds = Number(header);

  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.ceil(seconds * 1000);
  }

  // Or an HTTP date
  const dateMs = Date.parse(header);

  if (Number.isFinite(dateMs)) {
    return Math.max(0, dateMs - Date.now());
  }

  return null;
}

// Only retry selected temporary HTTP failures
function isRetryableStatus(status) {
  return [429, 500, 502, 503, 504].includes(status);
}

// Obtain an access token using client credentials
async function getAccessToken() {
  const response = await fetch(`${BASE_URL}/oauth/token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      grant_type: "client_credentials",
      client_id: process.env.OAUTH_CLIENT_ID,
      client_secret: process.env.OAUTH_CLIENT_SECRET
    }),
    signal: AbortSignal.timeout(10000)
  });

  if (!response.ok) {
    throw new Error(
      `OAuth token request failed: HTTP ${response.status}`
    );
  }

  const data = await response.json();

  return data.access_token;
}

// Retry a reservation using one idempotency key
async function createReservationWithRetry(
  accessToken,
  sku,
  quantity
) {
  const idempotencyKey = crypto.randomUUID();

  console.log("Idempotency key:", idempotencyKey);

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    console.log(`\nAttempt ${attempt} of ${MAX_ATTEMPTS}`);

    let response;

    try {
      response = await fetch(`${BASE_URL}/api/reservations`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${accessToken}`,
          "Idempotency-Key": idempotencyKey
        },
        body: JSON.stringify({ sku, quantity }),
        signal: AbortSignal.timeout(10000)
      });

    } catch (error) {
      console.log("Network or timeout error:", error.message);

      if (attempt === MAX_ATTEMPTS) {
        throw new Error(
          "Maximum retry attempts reached after network failures"
        );
      }

      const delay = calculateBackoff(attempt);

      console.log(`Waiting ${delay}ms before retry...`);

      await sleep(delay);
      continue;
    }

    console.log("HTTP status:", response.status);

    if (response.ok) {
      const data = await response.json();

      console.log("Reservation result:", data);

      return data;
    }

    const errorBody = await response.text();

    console.log("Error response:", errorBody);

    if (!isRetryableStatus(response.status)) {
      throw new Error(
        `Non-retryable HTTP error: ${response.status}`
      );
    }

    if (attempt === MAX_ATTEMPTS) {
      throw new Error(
        `Maximum retry attempts reached: HTTP ${response.status}`
      );
    }

    const retryAfterMs = getRetryAfterMs(response);

    const delay =
      retryAfterMs ?? calculateBackoff(attempt);

    console.log(`Waiting ${delay}ms before retry...`);

    await sleep(delay);
  }
}

// Main program
async function main() {
  try {
    console.log("Requesting OAuth access token...");

    const accessToken = await getAccessToken();

    console.log("OAuth authentication successful.");

    await createReservationWithRetry(
      accessToken,
      "ABC-123",
      1
    );

    console.log("\nClient finished successfully.");

  } catch (error) {
    console.error("\nClient failed:", error.message);
    process.exitCode = 1;
  }
}

main();