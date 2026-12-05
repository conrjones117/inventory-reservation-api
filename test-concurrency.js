
const url = "http://localhost:3000/api/reservations";

async function createReservation() {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      sku: "TEST-001",
      quantity: 4
    })
  });

  return {
    status: response.status,
    body: await response.json()
  };
}

async function runTest() {
  const results = await Promise.all([
    createReservation(),
    createReservation()
  ]);

  console.log(JSON.stringify(results, null, 2));
}

runTest().catch(console.error);
