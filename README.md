
# Enterprise Inventory Reservation & Asynchronous Integration API

## 1. Project Overview

An enterprise-style inventory reservation and API integration
platform built using Node.js, Express, and PostgreSQL.

The project demonstrates the design, implementation, testing,
and documentation of reliable backend integrations, including
synchronous and asynchronous API processing, authentication,
database persistence, webhook delivery, retry mechanisms,
and duplicate transaction prevention.

The platform simulates inventory reservation workflows commonly
found in enterprise ERP, order management, warehouse management,
and middleware integration environments.

## 2. Project Objectives

- Design and implement RESTful API endpoints.
- Demonstrate internal and external API integrations.
- Implement synchronous and asynchronous transaction processing.
- Maintain persistent transaction records using PostgreSQL.
- Protect API endpoints using JWT bearer authentication.
- Implement API rate limiting and request validation.
- Prevent duplicate business transactions through idempotency.
- Implement reliable webhook delivery and retry mechanisms.
- Authenticate webhook messages using HMAC signatures.
- Validate system behavior through integration and regression testing.
- Document API contracts and system architecture.

## 3. Technology Stack

| Technology | Purpose |
|---|---|
| Node.js | Backend application runtime |
| Express.js | REST API framework |
| JavaScript | Application and integration logic |
| PostgreSQL | Persistent data storage |
| JWT | Bearer token authentication |
| HMAC | Webhook signature verification |
| Postman | API testing and regression testing |
| OpenAPI | API contract documentation |
| Mermaid | Architecture and sequence diagrams |
| JSONPlaceholder | External API integration demonstration |
| Git / GitHub | Source control and project publication |

## 4. System Architecture

The application consists of four independently running
Node.js processes supported by a PostgreSQL database.

| Component | Responsibility |
|---|---|
| Express API | Receives requests, validates inputs, and processes transactions |
| Reservation Worker | Processes asynchronous reservation jobs |
| Webhook Delivery Worker | Delivers webhook events and manages retries |
| Webhook Receiver | Validates and records incoming webhook events |
| PostgreSQL | Stores jobs, reservations, and webhook events |

### Architecture Diagram

```mermaid
flowchart LR
    C[API Client] --> A[Express API]
    A --> I[Inventory Service]
    A --> E[External API]
    A --> D[(PostgreSQL)]
    D --> W[Reservation Worker]
    W --> D
    D --> WD[Webhook Delivery Worker]
    WD --> R[Webhook Receiver]
    WD --> D
    R --> D
```

For detailed architecture and sequence diagrams, see
[Architecture Documentation](docs/architecture.md).
For detailed functional and nonfunctional requirements,
acceptance criteria, and requirements traceability, see
[Technical Requirements Document](docs/technical-requirements.md).

## 5. Core Functionality

### 5.1 REST API Integrations

The inventory lookup and product-check endpoints return
baseline mock inventory quantities. Existing reservations
are accounted for during reservation processing, rather
than being deducted from the inventory lookup response.

- Inventory lookup by SKU.
- Internal API-to-API communication.
- External API integration with JSONPlaceholder.
- Structured JSON responses.
- HTTP status codes and error handling.

### 5.2 Authentication and Security

- OAuth-style client credentials authentication.
- JWT bearer token generation and validation.
- Token expiration enforcement.
- Environment-based credential configuration.
- API rate limiting.
- Request payload validation.
- HMAC webhook signature verification.
- Webhook timestamp validation.

### 5.3 Synchronous Reservation Processing

The synchronous reservation endpoint processes inventory
reservation requests and returns the transaction result
directly to the requesting client.

Key capabilities include:

- Inventory availability validation.
- PostgreSQL transaction management.
- Concurrency protection.
- Persistent reservation records.
- Idempotency key validation.
- Duplicate reservation prevention.
- Conflicting idempotency key rejection.

### 5.4 Asynchronous Reservation Processing

The asynchronous job endpoint accepts reservation requests
and queues them for background processing.

The reservation worker processes queued jobs independently
of the original HTTP request.

Key capabilities include:

- Asynchronous job creation.
- Job status tracking.
- Background worker processing.
- Persistent job records.
- Worker recovery mechanisms.
- Separation of request acceptance and transaction execution.

### 5.5 Reliable Webhook Delivery

The application uses persistent outbox and inbox patterns
to support reliable event delivery and duplicate prevention.

Key capabilities include:

- Persistent outbound webhook events.
- Background webhook delivery.
- Automatic delivery retries.
- Delivery attempt tracking.
- Failed delivery status tracking.
- HMAC-signed webhook messages.
- Duplicate event detection.
- Persistent inbound webhook records.

The architecture supports at-least-once delivery attempts
with idempotent effects rather than guaranteeing exactly-once
execution or successful delivery under all conditions.

## 6. API Endpoints

### Primary API — Port 3000

| Method | Endpoint | Purpose |
|---|---|---|
| GET | /health | API health check |
| POST | /oauth/token | Generate access token |
| GET | /api/inventory/:sku | Retrieve inventory information |
| GET | /api/product-check/:sku | Internal API integration |
| GET | /api/external-todo/:id | External API integration |
| POST | /api/reservations | Create synchronous reservation |
| GET | /api/reservations/:id | Retrieve reservation |
| POST | /api/jobs | Create asynchronous reservation job |
| GET | /api/jobs/:id | Retrieve job status |

### Webhook Receiver — Port 4000

| Method | Endpoint | Purpose |
|---|---|---|
| GET | /health | Webhook receiver health check |
| POST | /webhooks/reservations | Receive reservation events |

See [OpenAPI Specification](openapi.yaml) for detailed
API contracts, request schemas, response schemas,
authentication requirements, and error responses.

## 7. Database Architecture

The application uses PostgreSQL to maintain persistent
transaction and integration records.

| Table | Purpose |
|---|---|
| jobs | Asynchronous job tracking |
| reservations | Inventory reservation records |
| webhook_outbox | Outbound webhook event tracking |
| webhook_inbox | Received webhook event tracking |

Database transactions, locking mechanisms, and uniqueness
constraints help maintain data integrity and prevent
duplicate business transactions.


## 8. Local Installation and Setup

### 8.1 Prerequisites

Install the following software before running the application:

| Software | Development Version / Requirement |
|---|---|
| Node.js | v24.22.0 |
| npm | v11.19.1 |
| PostgreSQL | v18.6 |
| psql | Compatible with PostgreSQL 18.6 |
| Git | Required for cloning the repository |
| Postman | Recommended for API testing |
| pgAdmin 4 | Optional database management tool |

The application was developed and tested locally using Windows
and PowerShell. Compatibility with other versions and operating
systems has not been formally validated.

### 8.2 Clone the Repository

Clone the repository and navigate to the project directory.

```bash
git clone https://github.com/conrjones117/inventory-reservation-api.git
cd inventory-reservation-api
```

### 8.3 Install Application Dependencies

Install the required Node.js dependencies using the committed
package-lock.json file.

```bash
npm ci
```
**Windows PowerShell troubleshooting**

If `npm ci` fails because PowerShell script execution is disabled, use:

```powershell
npm.cmd ci
```

This installs the same dependencies without requiring changes to the PowerShell execution policy.

### 8.4 Initialize the PostgreSQL Database

Ensure that the PostgreSQL server is running.

Create a new, empty database using pgAdmin or the PostgreSQL
command-line client.

Example using psql:

```bash
psql -U postgres -d postgres -c "CREATE DATABASE inventory_db;"
```

From the project root, execute the provided database schema:

```bash
psql -U postgres -d inventory_db -v ON_ERROR_STOP=1 -f sql/schema.sql
```

The schema creates the following application tables:

- jobs
- reservations
- webhook_outbox
- webhook_inbox

The schema also creates the required primary keys, foreign keys,
unique indexes, identity sequences and check constraints.

The schema contains no existing transaction data.

The schema export was generated using PostgreSQL 18.6 and
contains psql-specific commands. Use a compatible psql client
to execute the file.

If psql is not recognized, add the PostgreSQL bin directory
to your system PATH or invoke psql using its full executable path.

For Windows users who encounter executable or schema
file path issues, the schema can also be restored using
absolute paths in PowerShell:

```powershell
& "C:\Program Files\PostgreSQL\18\bin\psql.exe" -U postgres -d inventory_db -v ON_ERROR_STOP=1 -f "C:\path\to\inventory-api\sql\schema.sql"
```

Replace the example paths with the actual PostgreSQL
installation and repository locations on your computer.

Do not execute the schema against an existing application database.

### 8.5 Configure Environment Variables

Create a local .env file from the provided configuration template.

Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

Update the values in .env to match your local environment.

| Variable | Description |
|---|---|
| DB_HOST | PostgreSQL hostname |
| DB_PORT | PostgreSQL port |
| DB_NAME | Application database name |
| DB_USER | PostgreSQL username |
| DB_PASSWORD | PostgreSQL password |
| API_TOKEN | API authentication configuration |
| OAUTH_CLIENT_ID | OAuth client identifier |
| OAUTH_CLIENT_SECRET | OAuth client secret |
| JWT_SECRET | JWT signing secret |
| WEBHOOK_URL | Outbound webhook destination |
| WEBHOOK_SECRET | Webhook signing and verification secret |

Ensure that the database configuration matches the database
created in Section 8.4.

The default local webhook destination is:

```text
http://localhost:4000/webhooks/reservations
```

Replace all secret placeholders with securely generated values.

Random secrets can be generated using Node.js:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Generate separate values for each application secret.

The webhook delivery worker and webhook receiver must use
the same webhook signing secret.

Never commit the populated .env file or actual credentials
to source control.

### 8.6 Start the Application

Open four separate terminal sessions from the project root.

Terminal 1 - Express API:

```bash
node server.js
```

Terminal 2 - Reservation Processing Worker:

```bash
node worker.js
```

Terminal 3 - Webhook Receiver:

```bash
node webhook-receiver.js
```

Terminal 4 - Webhook Delivery Worker:

```bash
node webhook-delivery-worker.js
```

Keep all four processes running to support the complete
asynchronous reservation and webhook delivery workflow.

| Component | Local Address |
|---|---|
| Express API | http://localhost:3000 |
| Webhook Receiver | http://localhost:4000 |
| Reservation Worker | Background process |
| Webhook Delivery Worker | Background process |
| PostgreSQL | localhost:5432 |

### 8.7 Verify Application Connectivity

Verify the Express API health endpoint:

```powershell
Invoke-RestMethod http://localhost:3000/health
```

Verify the webhook receiver health endpoint:

```powershell
Invoke-RestMethod http://localhost:4000/health
```

Verify the inventory lookup endpoint:

```powershell
Invoke-RestMethod http://localhost:3000/api/inventory/ABC-123
```

Expected inventory response in a newly initialized environment:

```json
{
  "sku": "ABC-123",
  "quantity": 50
}
```

The application uses mock inventory data. A live ERP or
inventory management system is not required.

### 8.8 API and Integration Testing

Use Postman to test authentication, inventory lookups,
synchronous reservations, asynchronous job submission,
job status retrieval and webhook delivery.

#### Postman Collection Setup

The repository includes a reusable Postman collection and
environment template:

- [Postman Collection](postman/collection.json)
- [Postman Environment Template](postman/environment.json)

To run the automated regression tests:

1. Import both JSON files into Postman.
2. Select the imported local environment.
3. Populate OauthClientSecret using the OAUTH_CLIENT_SECRET
   value from your local .env file.
4. Confirm that clientId matches OAUTH_CLIENT_ID.
5. Ensure PostgreSQL and the Express API are running.
6. Run the Final Regression Tests folder using the
   Postman Collection Runner.
7. Confirm that all assertions pass.

The remaining collection requests support individual
functional, integration, and failure scenarios and are
not intended to be executed as one unconditional test suite.

For complete end-to-end integration testing, ensure
PostgreSQL and all four application processes described
in Section 8.6 are running.

Never populate actual credentials in the repository's
exported environment template.

#### Supporting Documentation

For detailed API contracts, refer to the
[OpenAPI Specification](openapi.yaml).

For system design and integration workflows, refer to the
[Architecture Documentation](docs/architecture.md).

For functional requirements and acceptance criteria, refer to the
[Technical Requirements Document](docs/technical-requirements.md).

### 8.9 Stop the Application

To stop the application, press Ctrl+C in each of the four
running terminal sessions.

PostgreSQL records persist independently of the Node.js
application processes.

## 9. Testing and Validation

The application was validated through manual API testing,
Postman assertions, database verification, failure simulation,
and end-to-end integration testing.

| Test Area | Result |
|---|---|
| REST API functionality | Passed |
| Internal API integration | Passed |
| External API integration | Passed |
| PostgreSQL persistence | Passed |
| Authentication and token validation | Passed |
| Request payload validation | Passed |
| Resource not found handling | Passed |
| Rate limiting and recovery | Passed |
| Synchronous reservation processing | Passed |
| Asynchronous job processing | Passed |
| Worker recovery | Passed |
| Reservation idempotency | Passed |
| Idempotency key conflict handling | Passed |
| Webhook delivery and retries | Passed |
| Failed webhook recovery | Passed |
| Webhook duplicate prevention | Passed |
| Webhook signature validation | Passed |
| Original Postman regression testing | 22 assertions passed |
| Exported Postman regression testing | All assertions passed |
| Final end-to-end regression | Passed |

These results reflect testing conducted in a local
development environment.

[Testing Results and Limitations](docs/testing-results.md)

## 10. Architectural Principles

The project demonstrates several principles commonly
used in enterprise integration architecture.

- Separation of concerns.
- Synchronous and asynchronous processing.
- Persistent transaction state.
- Transactional outbox and inbox patterns.
- Idempotent transaction processing.
- Retry and recovery mechanisms.
- Concurrency protection.
- API contract-driven documentation.
- Secure credential configuration.
- Structured error handling.

## 11. Known Limitations

This project is a local development and educational
portfolio implementation rather than a production-ready
enterprise platform.

Current limitations include:

- Mock inventory data rather than a live ERP integration.
- Local development infrastructure.
- Manual recovery of exhausted webhook delivery attempts.
- Limited automated regression test coverage.
- No production-scale load or performance testing.
- No automated CI/CD deployment pipeline.
- No centralized production monitoring infrastructure.
- Reservation retrieval by ID is unauthenticated in the local demonstration and would require authorization controls before production exposure.

## 12. Potential Future Enhancements

Potential enhancements outside the current project scope
include:

- Integration with a live ERP or inventory management system.
- Administrative webhook replay functionality.
- Centralized logging, monitoring, and alerting.
- Automated API regression testing through CI/CD.
- Cloud infrastructure deployment.
- Production-scale performance and concurrency testing.
- MCP server integration.
- AI agent integration with inventory and reservation services.

## 13. Project Purpose

This project was developed as a hands-on technical portfolio
to demonstrate practical knowledge of enterprise API
integrations, backend architecture, system reliability,
security, and technical program management.

The project covers the complete delivery lifecycle,
including requirements, architecture, implementation,
API documentation, integration testing, failure recovery,
and regression testing.
