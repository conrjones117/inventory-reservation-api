
require("dotenv").config();

const crypto = require("crypto");

const BASE_URL = "http://localhost:3000";

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`PASS: ${message}`);
    passed++;
  } else {
    console.error(`FAIL: ${message}`);
    failed++;
  }
}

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
    })
  });

  if (!response.ok) {
    throw new Error(
      `OAuth authentication failed: HTTP ${response.status}`
    );
  }

  const data = await response.json();

  return data.access_token;
}

async function sendReservation(
  token,
  sku,
  quantity,
  idempotencyKey = crypto.randomUUID()
) {
  const response = await fetch(
    `${BASE_URL}/api/reservations`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${token}`,
        "Idempotency-Key": idempotencyKey
      },
      body: JSON.stringify({ sku, quantity })
    }
  );

  const body = await response.json();

  return {
    status: response.status,
    body,
    requestId: response.headers.get("X-Request-ID")
  };
}

async function testHealthCheck() {
  console.log("\nTEST 1: Health check");

  const response = await fetch(`${BASE_URL}/health`);
  const body = await response.json();

  assert(response.status === 200, "Health returns 200");
  assert(body.status === "ok", "Health reports ok");

  assert(
    Boolean(response.headers.get("X-Request-ID")),
    "Health response includes request ID"
  );
}

async function testAuthentication() {
  console.log("\nTEST 2: Authentication");

  const response = await fetch(
    `${BASE_URL}/api/reservations`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": crypto.randomUUID()
      },
      body: JSON.stringify({
        sku: "TEST-IDEMPOTENT",
        quantity: 1
      })
    }
  );

  assert(
    response.status === 401,
    "Missing JWT returns 401"
  );
}

async function testValidation(token) {
  console.log("\nTEST 3: Request validation");

  const response = await sendReservation(
    token,
    "TEST-IDEMPOTENT",
    -1
  );

  assert(
    response.status === 400,
    "Invalid quantity returns 400"
  );

  assert(
    response.body.error?.code === "INVALID_QUANTITY",
    "Error code is INVALID_QUANTITY"
  );
}

async function testIdempotency(token) {
  console.log("\nTEST 4: Idempotency");

  const key = crypto.randomUUID();

  const first = await sendReservation(
    token,
    "TEST-IDEMPOTENT",
    1,
    key
  );

  const second = await sendReservation(
    token,
    "TEST-IDEMPOTENT",
    1,
    key
  );

  const conflict = await sendReservation(
    token,
    "TEST-IDEMPOTENT",
    2,
    key
  );

  assert(first.status === 201, "First request returns 201");

  assert(second.status === 200, "Replay returns 200");

  assert(
    first.body.reservationId === second.body.reservationId,
    "Replay returns the same reservation ID"
  );

  assert(
    second.body.idempotentReplay === true,
    "Replay is identified correctly"
  );

  assert(
    conflict.status === 409,
    "Changed payload with same key returns 409"
  );
}

async function testConcurrency(token) {
  console.log("\nTEST 5: Concurrent reservations");

  const key1 = crypto.randomUUID();
  const key2 = crypto.randomUUID();

  const [first, second] = await Promise.all([
    sendReservation(
      token,
      "TEST-CONCURRENT",
      4,
      key1
    ),
    sendReservation(
      token,
      "TEST-CONCURRENT",
      4,
      key2
    )
  ]);

  const statuses = [first.status, second.status].sort();

  assert(
    statuses[0] === 201 && statuses[1] === 409,
    "Concurrent requests return one 201 and one 409"
  );

  console.log("Concurrent statuses:", statuses);
}

async function main() {
  try {
    console.log("Starting reliability tests...");

    await testHealthCheck();
    await testAuthentication();

    const token = await getAccessToken();

    console.log("\nOAuth authentication successful.");

    await testValidation(token);
    await testIdempotency(token);
    await testConcurrency(token);

  } catch (error) {
    console.error("\nTest execution failed:", error.message);
    failed++;
  }

  console.log("\n==========================");
  console.log("RELIABILITY TEST SUMMARY");
  console.log("==========================");
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);

  if (failed > 0) {
    process.exitCode = 1;
  }
}

main();
