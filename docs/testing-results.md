# Testing Results and Limitations

**Project:** Enterprise Inventory Reservation & Asynchronous Integration API  
**Version:** 1.0  
**Date:** December 3, 2026  
**Assessment:** Local functional validation complete; production readiness not established.

## 1. Executive summary

The project was validated through local API testing, database inspection, asynchronous workflow testing, controlled failure scenarios, and Postman regression runs. The developer reported passing results for the scenarios below. This report consolidates those confirmations; it is not an independent execution report or certification.

## 2. Test environment and methodology

- Node.js v24.22.0, Express, PostgreSQL 18.6, Windows PowerShell and Postman.
- API on localhost:3000; webhook receiver on localhost:4000.
- Separate reservation and webhook delivery workers.
- Mock inventory and an external JSONPlaceholder API.
- HTTP status, response body, headers and database records were checked as appropriate.
- Controlled service interruptions and SQL-based webhook replay were used to exercise recovery.
- Tests were performed locally, not in a production-like distributed environment.

## 3. Functional and integration results

| ID | Scenario | Expected outcome | Reported result |
|---|---|---|---|
| FT-01 | API health | HTTP 200 | Pass |
| FT-02 | Inventory lookup | Correct SKU and nonnegative quantity | Pass |
| FT-03 | Internal product availability lookup | Availability matches quantity | Pass |
| FT-04 | External API lookup | Expected record returned | Pass |
| FT-05 | Synchronous reservation | Reservation created and persisted | Pass |
| FT-06 | Reservation retrieval | Stored reservation returned | Pass |
| FT-07 | Async job submission | HTTP 202 and job identifier | Pass |
| FT-08 | Async processing | Job completes and reservation persists | Pass |
| FT-09 | Webhook delivery | Outbox delivered and inbox record persisted | Pass |
| FT-10 | Missing resources | HTTP 404 | Pass |
| FT-11 | Invalid reservation inputs | HTTP 400; no reservation created | Pass |

## 4. Reliability, recovery and idempotency

| ID | Scenario | Expected outcome | Reported result |
|---|---|---|---|
| RT-01 | Webhook receiver offline | Reservation completes independently; delivery fails and retries | Pass |
| RT-02 | Retry exhaustion | Event reaches failed status after five attempts | Pass |
| RT-03 | Manual replay of failed event | Reset outbox state; delivery succeeds after receiver recovery | Pass |
| RT-04 | Reservation worker stopped | Job remains pending and completes after worker restarts | Pass |
| RT-05 | Same idempotency key and payload | HTTP 200 replay; same reservation; one stored record | Pass |
| RT-06 | Same key, different payload | HTTP 409 conflict | Pass |
| RT-07 | Replay delivered webhook | Duplicate acknowledged; one inbox record | Pass |

Pending-job recovery does not by itself demonstrate recovery from a crash at every possible point during an in-flight transaction. Manual SQL replay is a development recovery procedure, not a production administrative interface. The design targets at-least-once attempts with idempotent effects; delivery after retry exhaustion is not guaranteed without intervention.

## 5. Security and validation

| ID | Scenario | Expected outcome | Reported result |
|---|---|---|---|
| ST-01 | Valid OAuth client credentials | HTTP 200 and access token | Pass |
| ST-02 | Invalid client credentials | HTTP 401 | Pass |
| ST-03 | Missing Bearer token | HTTP 401 | Pass |
| ST-04 | Invalid Bearer token | HTTP 401 | Pass |
| ST-05 | Negative, missing or nonnumeric quantity | HTTP 400; no reservation created | Pass |
| ST-06 | Rate limit exceeded | HTTP 429; requests accepted again after window resets | Pass |
| ST-07 | Missing webhook signature headers | HTTP 401 | Pass |
| ST-08 | Invalid webhook signature | HTTP 401; no inbox record created | Pass |
| ST-09 | Postman export credential review | Public files contain references/templates rather than live credentials | Completed |

The developer confirmed the Postman security checklist, including unshared live credential values and revocation/removal of the temporary export API key. Repository-wide secret scanning and Git history verification remain separate publishing checks. No penetration test or comprehensive security assessment was performed. A dedicated stale-timestamp test result is not established in this report.

## 6. Reproducibility and regression testing

| Scenario | Reported result |
|---|---|
| Restore schema into a new empty PostgreSQL database | Pass |
| Verify four tables and empty initial state | Pass |
| Start API and workers using the new database | Pass |
| Validate health, inventory and OAuth | Pass |
| Submit async job and verify reservation/webhook workflow | Pass |
| Restore original development database configuration | Completed |
| Original five-request Postman regression run | 22 assertions passed (reported) |
| Import sanitized collection and environment; rerun five-request regression folder | All assertions passed (reported) |

The reconstructed regression folder targets 20 explicit assertions across health, OAuth, inventory, product availability and external API lookup. The final run's exact assertion count was not supplied. The original 22-assertion result is a separate run. Individual negative and state-dependent requests are not intended to be run as one unconditional regression suite.

Database reproducibility was demonstrated using existing local dependencies, not a clean GitHub clone on a separate machine.

## 7. Observed performance

One successful asynchronous job (job 15, reservation 26) had the following recorded timestamps:

| Event | UTC timestamp |
|---|---|
| Job created | 2026-11-29T21:48:47.244Z |
| Processing started | 2026-11-29T21:48:48.759Z |
| Processing completed | 2026-11-29T21:48:48.803Z |

- Queue wait: 1,515 ms.
- Processing duration: 44 ms.
- Creation-to-completion: 1,559 ms.

These are observations from one job, not latency percentiles, HTTP acknowledgment timing, throughput benchmarks or SLA evidence.

## 8. Non-functional requirements and limitations

| Area | Assessment |
|---|---|
| Authentication | Locally validated for the scenarios above |
| TLS 1.2+ | Production target; local HTTP used |
| 99.9% availability | Not measured |
| Server error rate below 1% | Not measured |
| 95% of async acknowledgments within 500 ms | Not benchmarked |
| 50 job submissions/sec for five minutes | Not benchmarked |
| Inventory source | Mock data; no live ERP integration |
| Deployment | Local processes and database; no production infrastructure |
| Webhook recovery | Manual SQL replay after retry exhaustion |
| Automated testing | Limited Postman regression coverage; additional scenarios manually exercised |
| Observability | Local diagnostics; no validated centralized monitoring or alerting |
| CI/CD | No validated automated deployment pipeline |

## 9. Future enhancements (outside current scope)

- Live inventory integration with an enterprise system.
- Authorized and auditable webhook replay tooling.
- Automated integration tests and CI/CD.
- Centralized logs, metrics and alerts.
- Load, concurrency, security and fault-injection testing.
- Production deployment with TLS and managed secrets.

## 10. Conclusion

The project demonstrates local REST integration, persistent reservations, asynchronous job processing, retry handling, idempotency and authenticated webhook delivery. The reported tests support completion of the portfolio project's functional validation scope. Production readiness, availability, scalability and comprehensive security remain unverified. No additional application features are required to complete the current documentation milestone.

## 11. Clean-Clone Installation and Reproducibility Testing

**Test date:** December 5, 2026

### Objective

Validate that the published GitHub repository contains the source code,
dependency definitions, database schema, environment template, and
testing resources required to recreate and operate the application.

### Test Environment

- Operating system: Windows
- Source: Fresh clone of the GitHub repository
- Dependencies: Fresh installation using the committed package lock file
- Database: Newly created PostgreSQL database (inventory_clone_test)
- Configuration: New .env file created from .env.example
- Credentials: Newly generated application secrets
- Testing: Postman collection and environment imported from the repository

### Verification Results

| Test | Result |
|---|---|
| GitHub repository cloning | Passed |
| Repository file completeness | Passed |
| Clean dependency installation | Passed |
| npm dependency audit | 0 vulnerabilities reported |
| Database schema restoration | Passed |
| Initial database record counts | Passed |
| Environment configuration | Passed |
| Application process startup | Passed |
| Database connectivity | Passed |
| API and webhook receiver health checks | Passed |
| Inventory endpoint verification | Passed |
| Postman regression testing | Passed |
| OAuth access token generation | Passed |
| Asynchronous reservation processing | Passed |
| Reservation persistence | Passed |
| Webhook delivery and receipt | Passed |
| Outbox and inbox event ID matching | Passed |
| Git working tree verification | Passed |

### Installation Issue Identified

Windows PowerShell initially blocked execution of npm.ps1 due to
its execution policy.

The issue was resolved by running npm.cmd ci instead of npm ci.
No application source code, dependency versions, or system security
settings required modification.

The README installation instructions were updated to document
this workaround.

### Conclusion

The application was successfully recreated from the published GitHub
repository using fresh dependencies, a new database, and independently
configured application credentials.

No application source code modifications were required to complete
the clean-clone installation and end-to-end testing.

### Testing Limitations

Testing was conducted on the existing Windows development computer.
This validates local installation reproducibility but does not establish
compatibility across all operating systems, independent infrastructure,
or production deployment environments.
