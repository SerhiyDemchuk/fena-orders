# Architecture

## High-level architecture (production target)

```mermaid
flowchart LR
  user(["Customer browser"])

  subgraph edge["Edge"]
    cdn["CDN / static hosting<br/>React SPA"]
    lb["Load balancer<br/>TLS, health checks"]
  end

  subgraph app["Application tier (stateless, horizontally scaled)"]
    api1["API instance 1<br/>Fastify"]
    api2["API instance N<br/>Fastify"]
  end

  subgraph data["Data tier"]
    pg[("PostgreSQL primary<br/>orders, stock, outbox")]
    replica[("Read replica")]
  end

  subgraph workers["Background tier (scaled independently)"]
    exp["Expiry worker<br/>polls every few seconds"]
    disp["Outbox dispatcher<br/>retries with backoff"]
  end

  subgraph ext["Email delivery"]
    queue[["Message queue<br/>SQS / RabbitMQ"]]
    mailer["Email sender"]
    smtp["Email provider<br/>SES / SendGrid"]
  end

  obs["Logs, metrics, alerts"]

  user -->|"1. load app"| cdn
  user -->|"2. HTTPS API calls"| lb
  lb --> api1
  lb --> api2
  api1 -->|"3. one transaction per command"| pg
  api2 --> pg
  pg -.->|"replication"| replica
  exp -->|"4. claim overdue orders (SKIP LOCKED), expire, restock"| pg
  disp -->|"5. claim due outbox rows"| pg
  disp -->|"6. publish message"| queue
  queue -->|"7. consume"| mailer
  mailer -->|"8. send"| smtp
  api1 -.-> obs
  api2 -.-> obs
  exp -.-> obs
  disp -.-> obs

  classDef impl fill:#d4edda,stroke:#2e8b57,color:#000
  classDef sim fill:#fff3cd,stroke:#b8860b,color:#000
  classDef prod fill:#e9ecef,stroke:#666,stroke-dasharray:4 3,color:#000
  class api1,api2,pg,exp,disp impl
  class queue,mailer,smtp sim
  class cdn,lb,replica,obs prod
```

Legend: green = implemented, yellow = simulated locally, grey dashed = introduced only in production.

## What is implemented, simulated, or missing

| Component | Local implementation | Status |
|---|---|---|
| API (Fastify) | `api` container, can be run in several instances | implemented |
| PostgreSQL | `db` container, one instance | implemented (replica: production only) |
| Migrations + seed | `migrate` one-shot container | implemented |
| Expiry worker | `worker` process, `FOR UPDATE SKIP LOCKED` | implemented; scalable with `--scale worker=3` |
| Outbox dispatcher | same `worker` process, table-based queue | implemented |
| Message queue | the `Outbox` table plays this role | simulated |
| Email provider | `simulatedMailer` with a configurable failure rate | simulated |
| Scheduler | polling loop inside the worker | simulated |
| Load balancer, CDN | none | production only |
| Authentication | none, customer is identified by email (out of scope) | production only |
| Monitoring and alerting | console logs | production only |

## Components and responsibilities

- **API**: validates input, calculates totals, reserves stock, changes order state. Stateless, so any number of instances can run.
- **PostgreSQL**: the single source of truth. It also provides the coordination between instances (row locks, conditional updates).
- **Expiry worker**: finds unpaid orders past `expiresAt`, in one transaction marks them expired, returns the reserved stock and increments `abandonedOrdersCount`.
- **Outbox dispatcher**: sends emails from the `Outbox` table with retries and exponential backoff.

## Flows

**Order creation**: validate, load customer and products, pick prices in the customer's currency,
check the coupon, calculate totals, then in ONE transaction reserve stock and create the order.

**Payment**: conditional `UPDATE ... WHERE paymentStatus = 'pending' AND expiresAt > now`,
then in the same transaction: customer counter, payment attempt, outbox row.
The email is NOT sent here, so payment never waits for it.

**Expiry**: worker claims overdue orders with `FOR UPDATE SKIP LOCKED`. A concurrent payment
and an expiry cannot both win, because both use a conditional update on `paymentStatus`.

**Email**: the dispatcher claims due rows (`lockedUntil`), sends, then marks `sent`.
On failure: `attempts + 1`, next attempt after an exponential delay, `dead` after the limit.
Delivery is at-least-once, so every message carries an idempotency key.

## How the architecture addresses the requirements

| Requirement | Answer |
|---|---|
| Several instances in production | API is stateless; all shared state lives in PostgreSQL; coordination uses row locks and conditional updates |
| Different workloads | API and workers are separate processes that scale independently (`--scale worker=3`) |
| Work independent of API requests | expiry and email delivery run in the worker, not in request handlers |
| Many customers at once | stock reservation and state changes are atomic; covered by concurrency tests |
| Restarts and temporary failures | outbox rows survive crashes; locks expire; the worker loop catches and retries errors |
| Future growth | workers scale out; the outbox can publish to a real broker; a read replica can serve list queries |
