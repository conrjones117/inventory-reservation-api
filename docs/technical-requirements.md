# Technical Requirements Document

Enterprise Inventory Reservation & Asynchronous Integration API

Version 1.0 • 30 November 2026 • Local portfolio baseline

## 1. Executive summary

This project demonstrates a REST-based inventory reservation service with synchronous operations, a PostgreSQL-backed job queue, background processing and signed webhook notifications. The design emphasizes durable state, recoverability, controlled retries, idempotency and observable integration outcomes. Local development and planned functional regression testing are complete; production readiness is not certified.

## 2. Business problem and objectives

Enterprise integrations can experience network interruptions, unavailable downstream receivers, duplicate submissions and worker crashes. Durable processing and duplicate controls reduce the risk of stranded jobs, repeated business operations and lost notifications. The system must support immediate reservations, durable asynchronous acceptance, status visibility, recoverable processing and downstream notification of reservation outcomes.

## 3. Scope and system boundaries

In scope: mock inventory lookup, internal API calls, external JSONPlaceholder demonstration, synchronous reservations, authentication, validation, rate limiting, asynchronous job submission/status, worker recovery, signed webhooks, retries, outbox/inbox storage and idempotency. PostgreSQL stores transaction state; baseline SKU quantities are mock data, not a live ERP inventory feed.

Out of scope: warehouse fulfillment, shipping, carrier integrations, returns, refunds, customer order management, external inventory reconciliation, cloud deployment and AI/MCP integration. A webhook acknowledgment confirms event receipt, not downstream fulfillment. The external Todo API is independent of the reservation workflow.

## 4. Solution components and dependencies

| Component                            | Responsibility                                                                        |
|--------------------------------------|---------------------------------------------------------------------------------------|
| Express API (server.js)              | Port 3000; REST endpoints, validation, token issuance and reservation/job operations. |
| Reservation service / mock inventory | Availability checks, transactional reservation and idempotency.                       |
| PostgreSQL                           | Durable jobs, reservations, webhook_outbox and webhook_inbox.                         |
| Reservation worker (worker.js)       | Claims pending or stale jobs; records outcomes and events.                            |
| Webhook delivery worker              | Signs and delivers outbox events; tracks attempts and retries.                        |
| Webhook receiver                     | Port 4000; verifies and deduplicates incoming events.                                 |
| Postman / OpenAPI                    | Local API validation and contract documentation.                                      |

Dependencies: Node.js, npm, PostgreSQL, environment configuration and four running Node.js processes. See architecture.md and ../openapi.yaml for design and contracts.

## 5. Functional requirements

Requirement IDs FR-001–009 are retained from the prior TRD; FR-010–020 document existing capabilities. Acceptance criteria and evidence appear in sections 7–8.

| ID     | Requirement                                                                     | Local status                                  |
|--------|---------------------------------------------------------------------------------|-----------------------------------------------|
| FR-001 | Persist valid asynchronous requests; return HTTP 202 and a unique job ID.       | Passed                                        |
| FR-002 | Store job ID, payload, timestamps and initial pending status.                   | Passed                                        |
| FR-003 | Make processing jobs older than 60 seconds eligible for recovery.               | Earlier local pass                            |
| FR-004 | Use a stable per-job idempotency key during reprocessing.                       | Earlier local pass                            |
| FR-005 | Record business-rule failures such as insufficient inventory as failed jobs.    | Earlier local pass                            |
| FR-006 | Create durable outcome events and retry failed deliveries.                      | Passed                                        |
| FR-007 | Prevent duplicate outbox events per job/event type and inbox rows per event ID. | Passed locally                                |
| FR-008 | Expose job status by ID.                                                        | Passed                                        |
| FR-009 | Verify webhook signatures and reject stale timestamps.                          | Signature passed; stale timestamp unconfirmed |
| FR-010 | Return inventory information by SKU.                                            | Passed                                        |
| FR-011 | Call internal inventory API and derive stock availability.                      | Passed                                        |
| FR-012 | Retrieve and map external REST API data.                                        | Passed                                        |
| FR-013 | Create synchronous reservations transactionally with availability checks.       | Passed                                        |
| FR-014 | Retrieve a reservation by ID.                                                   | Local verification                            |
| FR-015 | Reject invalid request payloads without creating records.                       | Passed                                        |
| FR-016 | Replay identical synchronous requests without duplicate reservations.           | Passed                                        |
| FR-017 | Reject reuse of an idempotency key with different data.                         | Passed                                        |
| FR-018 | Enforce configured reservation rate limit and recover after window.             | Passed                                        |
| FR-019 | Issue JWT access tokens for valid client credentials.                           | Passed                                        |
| FR-020 | Support controlled manual recovery of exhausted webhook events.                 | Passed via SQL                                |

## 6. Nonfunctional requirements and verification status

| ID      | Requirement / target                                                                  | Evidence                                         |
|---------|---------------------------------------------------------------------------------------|--------------------------------------------------|
| NFR-001 | Protected endpoints reject missing, invalid or expired bearer tokens.                 | Local examples passed; not exhaustive per route. |
| NFR-002 | Externally exposed APIs use HTTPS with TLS 1.2 or higher.                             | Deployment target; not demonstrated.             |
| NFR-003 | Monthly availability at least 99.9%.                                                  | Proposed SLO; not measured.                      |
| NFR-004 | Server-side error rate below 1% of valid requests over rolling 24 hours.              | Proposed SLO; not measured.                      |
| NFR-005 | 95% of asynchronous acknowledgments within 500 ms under specified load.               | Not benchmarked.                                 |
| NFR-006 | Sustain 50 asynchronous submissions/sec for five minutes within latency/error limits. | Not benchmarked.                                 |

NFR-002–006 are retained as future production targets, not release gates for this local project. OAuth-style client credentials and JWT validation do not establish full OAuth 2.0 authorization-server compliance. TLS protects traffic in transit.

## 7. Acceptance criteria

| AC / FR suffix | Observable acceptance criterion                                                                                                          |
|----------------|------------------------------------------------------------------------------------------------------------------------------------------|
| 001–002        | Valid job returns 202; persisted record initially pending.                                                                               |
| 003            | Abandoned processing job older than 60 seconds is reclaimed and completes; outcome event is received.                                    |
| 004            | Reprocessing a job leaves one reservation for its stable key.                                                                            |
| 005            | Insufficient inventory results in failed job and reservation.failed notification.                                                        |
| 006            | Receiver outage triggers retries; recovery before exhaustion permits delivery.                                                           |
| 007            | Reprocessing leaves one outbox event per job/type; repeated event ID leaves one inbox record.                                            |
| 008            | Existing job returns status and result; unknown ID returns 404.                                                                          |
| 009            | Missing or invalid signature is rejected with 401; stale timestamp is rejected; no unauthorized inbox row.                               |
| 010–012        | Valid SKU returns quantity; unknown SKU returns 404; product check derives inStock; external Todo response maps id, title and completed. |
| 013–014        | Valid reservation returns 201 and persists; lookup returns matching reservation; unknown ID returns 404.    |
| 015            | Negative, missing or nonnumeric quantity returns 400; no reservation persisted.                             |
| 016            | Identical key and payload returns 200 replay with same ID; one reservation row.                             |
| 017            | Same key with changed payload returns 409 IDEMPOTENCY_KEY_CONFLICT.                                         |
| 018            | Excess requests return 429; requests succeed after the rate-limit window.                                   |
| 019            | Valid credentials return 200 and token; invalid credentials return 401.                                     |
| 020            | Exhausted event is reset to pending through controlled SQL; delivery succeeds and inbox contains the event. |
| NFR-001        | Missing, invalid and expired tokens return 401; valid token permits protected operation.                    |

## 8. Requirements traceability matrix

| Requirement     | Test evidence                                                                         | Outcome                                           |
|-----------------|---------------------------------------------------------------------------------------|---------------------------------------------------|
| FR-001–002, 008 | 9.1 and final smoke test: job 15 completed; reservation 26; all four tables verified. | Passed                                            |
| FR-003          | 7.7 Test 4: abandoned job; 9.2.4: pending job restart (distinct scenario).            | Earlier pass; pending recovery reconfirmed        |
| FR-004–005      | 7.7 Tests 5 and 2: reprocessing and insufficient inventory.                           | Earlier pass                                      |
| FR-006, 020     | 7.7 Test 3; 9.2: outage, five attempts exhausted, manual reset and delivery.          | Passed                                            |
| FR-007          | 7.7 Test 6; 9.3.3: delivered event replay, one inbox row.                             | Passed                                            |
| FR-009          | 9.4.8: missing/invalid signatures; stale timestamp case not separately evidenced.     | Partial evidence                                  |
| FR-010–012, 019 | 9.4.9: five-request runner, 22 assertions passed; 9.4 invalid credentials.            | Passed                                            |
| FR-013–014      | 9.3.1 synchronous create; earlier reservation lookup; 9.4 missing ID.                 | Local verification                                |
| FR-015, 018     | 9.4.5 and 9.4.7: validation, 429 and recovery.                                        | Passed                                            |
| FR-016–017      | 9.3.1–2: one reservation on replay; changed payload 409.                              | Passed; conflict DB check not separately recorded |
| NFR-001         | 9.4 authentication; final regression expired token rejected, fresh token succeeded.   | Passed locally                                    |
| NFR-002–006     | No deployment or load/availability validation.                                        | Not tested                                        |

## 9. Known limitations and production considerations

- The 60-second stale-job threshold is not a complete distributed lease. Slow active jobs could be reclaimed concurrently; ownership, heartbeats and fencing are future considerations.

- Reservation persistence and job completion are separate transactional operations. Idempotency mitigates duplicate reservations but does not eliminate every failure window.

- Webhook delivery aims for at-least-once attempts with idempotent effects, not exactly-once execution or guaranteed delivery. Inbox deduplication protects repeated event IDs; direct replay was locally verified.

- Delivery retries are bounded. Exhausted events require manual SQL recovery today; controlled replay tooling, dead-letter handling and alerting are future enhancements.

- Sender and receiver share a local PostgreSQL database. Production participants would normally manage independent data stores, credentials and operational ownership.

- Mock inventory, local HTTP, limited automated coverage and absence of production-scale load tests, centralized monitoring and CI/CD limit the conclusions that can be drawn.

- The 22-assertion collection checks token generation and public read endpoints; it does not by itself validate token consumption or the complete asynchronous workflow. Separate manual tests cover those paths.

- A downstream HTTP 200 acknowledgment does not verify fulfillment or shipping.

## 10. Validation and sign-off

Status: v1.0 local portfolio requirements baseline. The project owner reported completion of Milestone 9, including final regression. Earlier Lesson 7.7 results are carried forward from the prior TRD; later results are based on reported local testing, not an independent rerun or source-code audit. The stale timestamp case and post-conflict database check are not separately evidenced. No new features are required for this documentation milestone.

Database reproducibility, environment configuration,
Postman collection sanitization, exported regression
testing, and testing evidence documentation have been
completed and locally verified.

Remaining publication activities include final
documentation review, repository-wide credential
verification, GitHub publication, and clean-clone
installation verification.

Production SLOs and deployment controls remain outside
the local project sign-off.

Reference baseline: Inventory_Reservation_API_TRD_v0.2.docx (internal version label 0.1, 16 November 2026); architecture.md; openapi.yaml v1.0.0; reported Lessons 7.7 and 9.1–9.4 results.
