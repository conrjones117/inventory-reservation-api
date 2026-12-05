# Inventory Reservation API — System Architecture

**Milestone:** 8.3 — Architecture and Data Flow Diagrams  
**Status:** Portfolio documentation — local development implementation  
**Companion specification:** [`../openapi.yaml`](../openapi.yaml)

## 1. Executive summary

This project demonstrates synchronous and asynchronous inventory reservation workflows using Node.js, Express, and PostgreSQL. An API client can create a reservation immediately or submit a durable job for background processing. A separate delivery worker sends signed webhook events to a receiving service, which verifies and deduplicates incoming events.

The design separates **request acceptance**, **business processing**, **event delivery**, and **event receipt**. That separation supports independent retries and recovery from temporary component failures. It also introduces tradeoffs: additional operational complexity, queue backlogs, and the need to monitor eventual completion.

> **Scope note:** This is a local demonstration, not a production deployment. The sending and receiving services use the same PostgreSQL connection in this implementation, although they represent distinct integration participants. Any deployment to separate organizations would require independently managed databases, secrets, networking, and operational ownership.

## 2. System context and components

```mermaid
flowchart TD
    Client["Client / Postman"]
    API["Express API :3000"]
    Service["Reservation service"]
    Inventory["Mock inventory data"]
    DB[("PostgreSQL: jobs, reservations, outbox, inbox")]
    Jobs["Reservation job worker"]
    Delivery["Webhook delivery worker"]
    Receiver["Webhook receiver :4000"]

    Client -->|"Token, reservation, job, status requests"| API
    API -->|"Synchronous reservation"| Service
    API -->|"Create jobs"| DB
    DB -->|"Return job status"| API
    Jobs <-->|"Claim jobs / save outcomes"| DB
    Jobs -->|"Process reservation"| Service
    Service <-->|"Validate, reserve, idempotency"| DB
    Service -->|"Check SKU availability"| Inventory
    Delivery <-->|"Claim outbox / update delivery"| DB
    Delivery -->|"Signed reservation webhook"| Receiver
    Receiver -->|"Persist inbox event"| DB
```

| Component | Primary responsibility |
| --- | --- |
| Express API (`server.js`, port 3000) | Routes, request validation, OAuth token issuance, JWT-protected operations, synchronous reservations, and asynchronous job submission/status |
| Reservation service | Applies reservation validation, availability checks, transaction/locking logic, and idempotency |
| PostgreSQL | Durable storage for jobs, reservations, outgoing webhook events, and received webhook events |
| Reservation job worker (`worker.js`) | Claims pending or recoverable jobs, executes reservation logic, and records job outcomes and completion/failure events |
| Webhook delivery worker (`webhook-delivery-worker.js`) | Delivers outbox events, records delivery results, and schedules retries |
| Webhook receiver (`webhook-receiver.js`, port 4000) | Verifies signed requests, validates event structure, stores accepted events, and acknowledges duplicates |
| Mock inventory | Provides SKU-level quantities for the demonstration |

### Supporting API demonstrations (outside this diagram)

The Express server also includes `GET /api/external-todo/:id`, which calls the external JSONPlaceholder Todo API to demonstrate an outbound REST integration. It is **not part of the reservation workflow**, so it is intentionally excluded from the main architecture diagram. Inventory lookup and product-check endpoints are likewise documented in `openapi.yaml`; the mock inventory data remains in this diagram because the reservation service uses it to check availability.

## 3. PostgreSQL data model

Four logical tables support the integration:

| Table | What it records | Typical writers | Typical readers |
| --- | --- | --- | --- |
| `jobs` | Work requested, job payload, processing status, results, errors, and timestamps | API server; reservation worker | Reservation worker; API status endpoint |
| `reservations` | Completed business reservations, SKU, quantity, status, creation time, and idempotency-related information | Reservation service | Reservation service; reservation lookup endpoint |
| `webhook_outbox` | Events awaiting delivery or already attempted, including delivery/retry state | Reservation worker; webhook delivery worker | Webhook delivery worker |
| `webhook_inbox` | Received event IDs, event types, and event payloads | Webhook receiver | Webhook receiver's uniqueness check; potential downstream consumers |

```mermaid
flowchart LR
    API["API"] -->|"Insert / query"| J[("jobs")]
    API -->|"Synchronous create / lookup"| R[("reservations")]
    W["Reservation worker"] <-->|"Claim / complete"| J
    W -->|"Create or replay"| R
    W -->|"Queue result event"| O[("webhook_outbox")]
    D["Delivery worker"] <-->|"Claim / retry / mark delivered"| O
    D -->|"HTTP webhook"| H["Receiver"]
    H -->|"Insert if new"| I[("webhook_inbox")]
```

**Important:** These tables do not represent four independent queues. `jobs` and `webhook_outbox` are database-backed work queues; `reservations` is business state; `webhook_inbox` is a receipt/deduplication record. In a real cross-company integration, the receiver's inbox would ordinarily be owned by the receiving organization.

### Outbox versus inbox

- **Outbox (sender):** “What events must I deliver, and what is their delivery state?”
- **Inbox (receiver):** “Which event IDs have I already accepted?”
- **Acknowledgment:** The receiver returns HTTP `200` after accepting or recognizing an event. The sender uses that response to update its own outbox. An inbox row does **not** automatically update the sender's outbox.

## 4. Synchronous reservation flow

`POST /api/reservations` executes reservation logic during the HTTP request. It requires a valid bearer token with the reservation scope and a valid `Idempotency-Key` header. The reservation service validates the SKU and quantity, checks available inventory, and persists the reservation transactionally. A successful first request returns HTTP `201`; a valid replay can return HTTP `200` with the prior reservation.

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant A as Express API
    participant S as Reservation service
    participant P as PostgreSQL
    C->>A: POST /api/reservations + JWT + Idempotency-Key
    A->>A: Authenticate, authorize, rate-limit
    A->>S: createReservation(sku, quantity, key)
    S->>P: Transaction, idempotency lookup, inventory checks
    alt Matching prior request
        P-->>S: Existing reservation
        S-->>A: Replay response
        A-->>C: HTTP 200
    else New valid reservation
        S->>P: Insert reservation and commit
        S-->>A: Created reservation
        A-->>C: HTTP 201
    else Invalid or conflicting request
        S-->>A: Validation / conflict error
        A-->>C: Appropriate 4xx response
    end
```

**Tradeoff:** The client receives a definitive result in the request/response cycle, but remains dependent on timely processing and database availability.

## 5. Asynchronous reservation and notification flow

`POST /api/jobs` persists a pending job and returns HTTP `202 Accepted` with a job ID and status URL. **Accepted does not mean completed.** The worker later processes the job, stores the result, and queues a webhook event. The client can independently query `GET /api/jobs/{id}`.

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant A as Express API
    participant P as PostgreSQL
    participant W as Reservation worker
    participant D as Delivery worker
    participant H as Webhook receiver
    C->>A: POST /api/jobs + JWT
    A->>P: Insert pending job
    A-->>C: HTTP 202 + jobId + statusUrl
    W->>P: Claim pending job
    P-->>W: Job payload
    W->>P: Create/replay reservation and record outcome
    W->>P: Update job and queue completion/failure event
    C->>A: GET /api/jobs/{id}
    A->>P: Read job status
    A-->>C: Current status and result
    D->>P: Claim pending outbox event
    D->>H: POST /webhooks/reservations + signature headers
    H->>H: Verify signature and validate event
    H->>P: Insert inbox event if not present
    H-->>D: HTTP 200 + duplicate flag
    D->>P: Mark delivery successful
```

The workers are independently executable processes. The API does not need to keep the original client connection open while a reservation is processed or while a webhook is retried.

## 6. Crash recovery and idempotency

A worker may crash after creating a reservation but before recording a completed job status. Once its processing claim becomes stale, the job can be reclaimed and retried. Reusing the **same stable idempotency key** allows the reservation service to return the existing reservation instead of creating a duplicate.

```mermaid
sequenceDiagram
    autonumber
    participant W as Restarted worker
    participant P as PostgreSQL
    participant S as Reservation service
    W->>P: Reclaim stale processing job
    P-->>W: Original job payload
    W->>S: Retry using original idempotency key
    S->>P: Look up key and request fingerprint
    P-->>S: Matching existing reservation
    S-->>W: Return existing reservation
    W->>P: Complete job and ensure result event exists
    Note over W,P: No second reservation is created
```

The system aims for **at-least-once attempts with idempotent effects**, not a blanket guarantee of exactly-once execution. Correctness depends on stable keys, transaction boundaries, uniqueness constraints, and safe worker recovery.

## 7. Webhook delivery, retries, and deduplication

The reservation worker records a `reservation.completed` or `reservation.failed` event for delivery. The webhook delivery worker sends it to `POST http://localhost:4000/webhooks/reservations` with `X-Webhook-Timestamp` and `X-Webhook-Signature` headers. The receiver verifies the signature against the raw JSON body and shared secret, validates the event, and inserts it into `webhook_inbox` using `ON CONFLICT (event_id) DO NOTHING`.

The receiver returns HTTP `200` with `received: true`, the `eventId`, and `duplicate: true` or `false`. A duplicate is acknowledged rather than rejected so that a retry can terminate successfully.

```mermaid
sequenceDiagram
    autonumber
    participant D as Delivery worker
    participant O as Outbox
    participant H as Receiver
    participant I as Inbox
    D->>O: Claim pending event
    D->>H: POST signed Event 123
    H->>I: Insert Event 123
    I-->>H: Newly inserted
    H--xD: HTTP 200 response lost
    D->>O: Record failure / schedule retry
    Note over D: Retry when eligible
    D->>H: POST same Event 123
    H->>I: Insert Event 123 ON CONFLICT DO NOTHING
    I-->>H: Already exists
    H-->>D: HTTP 200, duplicate=true
    D->>O: Mark delivered
```

The implementation has a bounded retry policy with backoff. When retry attempts are exhausted, the event requires investigation or an explicit recovery procedure; retries do not continue indefinitely.

### Receiver validation and acknowledgment

The receiver requires:

- A configured `WEBHOOK_SECRET` (otherwise HTTP `503`).
- A valid signed request with `X-Webhook-Timestamp` and `X-Webhook-Signature` (otherwise HTTP `401`).
- Valid JSON (otherwise HTTP `400`).
- An event containing a UUID-formatted `eventId`, an `eventType` of `reservation.completed` or `reservation.failed`, a positive safe-integer `jobId`, and an object-valued `data` (otherwise HTTP `400`).
- A successful inbox database write (otherwise HTTP `503`).

**Boundary of the acknowledgment:** HTTP `200` confirms that the receiver has accepted or already recorded the event. It does **not** confirm that a downstream business workflow has finished. The demonstration receiver stores events; it does not perform a separate downstream Salesforce/customer action.

## 8. Operational failure scenarios

| Scenario | Expected behavior | Operational consideration |
| --- | --- | --- |
| Client disconnects after HTTP `202` | Persisted job remains available to worker | Client should use job ID/status endpoint |
| Worker unavailable | Pending jobs remain in PostgreSQL | Monitor queue depth and oldest pending age |
| Worker crashes mid-job | Stale processing job can be reclaimed | Ensure replay uses same idempotency key |
| Reservation succeeds but webhook delivery fails | Outbox event remains eligible for retry | Monitor attempts and exhausted events |
| Receiver persists event but response is lost | Sender retries; inbox recognizes duplicate | Preserve event ID across attempts |
| Receiver is down | Delivery fails and retries according to policy | Alert on sustained failures |
| Database unavailable | API, workers, and receiver may be unable to persist state | Shared infrastructure dependency |
| Incoming job rate exceeds processing capacity | Backlog and completion latency grow | Backpressure, scaling, and monitoring needed |

## 9. Security and reliability controls

- **Authentication/authorization:** The main API issues short-lived JWT bearer tokens through `POST /oauth/token`. Protected reservation/job operations require the appropriate scope.
- **Idempotency:** Reservation creation uses a caller-supplied idempotency key and request fingerprint to reject conflicting reuse and safely replay matching requests.
- **Concurrency:** Reservation service uses database transactions and advisory locks to coordinate inventory allocation and idempotency checks.
- **Webhook authenticity:** Receiver verifies a signature over the raw request body and supplied timestamp. Consult `webhook-signature.js` for the exact HMAC algorithm, canonical signing input, and permitted clock skew; these details are not asserted here.
- **Receiver deduplication:** Inbox uniqueness on event ID avoids duplicate inserts.
- **Delivery recovery:** Outbox state enables retries without re-running the reservation operation.

**Known production-hardening considerations:** Exhausted
outbox events currently require controlled manual SQL
recovery, which was validated during local testing.
Production implementations should provide authorized and
auditable replay tooling.

Additional considerations include verifying transaction
boundaries between reservation persistence, job completion
and outbox creation; documenting the exact webhook signature
scheme and timestamp window; and securing reservation
retrieval endpoints before production exposure.

## 10. API surface and service boundaries

**Main API — port 3000:** `GET /health`, `GET /api/inventory/{sku}`, `GET /api/product-check/{sku}`, `GET /api/external-todo/{id}`, `POST /oauth/token`, `POST /api/reservations`, `GET /api/reservations/{id}`, `POST /api/jobs`, `GET /api/jobs/{id}`.

**Webhook receiver — port 4000:** `GET /health`, `POST /webhooks/reservations`.

Both services expose `/health`, but they are different endpoints because they run on different ports. For request/response schemas and error status details, see the companion [`openapi.yaml`](../openapi.yaml).

## 11. Architecture decisions and tradeoffs

| Decision | Benefit | Tradeoff |
| --- | --- | --- |
| Support synchronous and asynchronous reservations | Demonstrates immediate-result and deferred-result contracts | Two execution paths to maintain and test |
| PostgreSQL-backed jobs | Durable processing without a separate message broker | Database polling/contention and shared DB dependency |
| Separate reservation and delivery workers | Independent scaling and failure recovery | More processes and state transitions |
| Transactional-style outbox design | Persists events for reliable later delivery | Requires careful atomicity and reconciliation design |
| Receiver inbox with event ID uniqueness | Safe handling of repeated delivery attempts | Inbox growth and downstream processing coordination |
| Local receiver on port 4000 | End-to-end testing of signing, delivery, and deduplication | Not an independently deployed external consumer |

## 12. Suggested demonstration walkthrough

1. Start PostgreSQL, the API server, reservation worker, webhook delivery worker, and webhook receiver.
2. Obtain a JWT through `POST /oauth/token`.
3. Submit `POST /api/jobs` and observe HTTP `202` plus a job ID.
4. Query `GET /api/jobs/{id}` until it reaches a terminal state.
5. Inspect the corresponding `reservations`, `jobs`, `webhook_outbox`, and `webhook_inbox` records.
6. Stop the webhook receiver, submit another job, and observe outbox retry behavior.
7. Restart the receiver and confirm that the event is eventually acknowledged and persisted. This assumes retry attempts have not already been exhausted. 
8. Re-send the same signed event ID (with a valid timestamp/signature) and observe `duplicate: true` without a second inbox row.

*This walkthrough describes intended verification steps; it is not a claim that every step was executed during documentation creation.*
