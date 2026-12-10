# Orders module

The Orders module of an e-commerce project: order creation with VAT and discount coupons,
simulated payments, automatic order expiry, simulated refunds and confirmation emails.

**Stack:** Node.js 24, TypeScript, Fastify, PostgreSQL, Prisma, Zod, Vitest, React + Vite.

## Contents

- [Quick start](#quick-start)
- [Running the tests](#running-the-tests)
- [Seed data](#seed-data)
- [API](#api)
- [Try it with curl](#try-it-with-curl)
- [Project structure](#project-structure)
- [Scripts](#scripts)
- [Configuration](#configuration)
- [Troubleshooting](#troubleshooting)
- [Documentation](#documentation)

## Quick start

Requirements: Docker with Compose, Node.js 24, npm.

```bash
# 1. Database, migrations, seed data, API and background worker
docker compose up --build -d

# 2. Frontend
cd web
npm install
npm run dev
```

- Frontend: http://localhost:5173
- API: http://localhost:3000 (for example `GET /products`)

The `migrate` service runs once, applies migrations to both the application database
(`orders`) and the test database (`orders_test`) and seeds `orders`. `api` and `worker`
start after it finishes. Check with `docker compose ps` and `docker compose logs migrate`.

To start from scratch (this deletes all data): `docker compose down -v`.

## Running the tests

Tests run on your machine against the `orders_test` database from Docker.

```bash
docker compose up -d                  # if not already running
cp .env.example .env
cp .env.test.example .env.test
npm install
npm run setup
npm run db:generate                   # generates the Prisma client
npm test
```

Type checking: `npm run typecheck`. Frontend: `cd web && npm run build`.

Notes:

- Test files run one after another (`fileParallelism: false`) because they share one database.
- `resetDb` truncates tables, so it refuses to run unless `DATABASE_URL` contains `_test`.
- Business logic (pricing, coupon and price rules) is tested without a database.
  Order creation, payment, refund, expiry and the email outbox are tested through the
  real API against PostgreSQL, including concurrent requests.

## Seed data

| Customer | Country / currency | Coupons |
|---|---|---|
| `alice@example.com` | GB / GBP | `SAVE10` (10%), `FURN15` (15%, furniture only), `OLD20` (expired) |
| `bob@example.com` | IE / EUR | `SAVE10` (10%) |
| `carol@example.com` | GB / EUR | none |

| Product | Purpose |
|---|---|
| `prod_sofa`, `prod_headphones` | regular products with both prices |
| `prod_giftcard` | has a GBP price only (cannot be ordered by EUR customers) |
| `prod_desk` | one unit in stock (concurrency) |
| `prod_lamp` | out of stock, selling allowed (pre-order) |
| `prod_monitor` | out of stock, selling not allowed |

## API

| Method | Path | Description |
|---|---|---|
| GET | `/products` | product list |
| POST | `/orders` | create an order: `{ email, items: [{ productId, quantity }], couponCode? }` |
| GET | `/orders?email=&paymentStatus=&limit=` | orders of a customer, newest first |
| GET | `/orders/:id?email=` | order details |
| POST | `/orders/:id/payments` | simulate a payment: `{ email, outcome: "success" \| "failure" }` |
| POST | `/orders/:id/refund` | full refund of a paid order: `{ email }` |
| GET | `/health` | liveness check |

Errors always look like `{ "error": "message" }`:
`400` invalid input, `404` not found (also for another customer's order),
`409` conflicting state (for example paying twice), `422` business rule violation
(unknown product, no price in the order currency, unsuitable coupon).

Order lifecycle:

```
pending --pay (success)--> paid --refund--> refunded
   |
   +--no payment for 10 minutes--> expired
```

## Try it with curl

```bash
# create an order
curl -s -X POST localhost:3000/orders -H "Content-Type: application/json" \
  -d '{"email":"alice@example.com","couponCode":"FURN15","items":[{"productId":"prod_sofa","quantity":1}]}'

# pay it (use the id from the response)
curl -s -X POST localhost:3000/orders/<id>/payments -H "Content-Type: application/json" \
  -d '{"email":"alice@example.com","outcome":"success"}'

# refund it
curl -s -X POST localhost:3000/orders/<id>/refund -H "Content-Type: application/json" \
  -d '{"email":"alice@example.com"}'
```

Watch the worker handle emails (some simulated failures are retried):
`docker compose logs -f worker`.

To see order expiry quickly, move the deadline of an unpaid order into the past:

```bash
docker compose exec db psql -U postgres -d orders -c \
  "UPDATE \"Order\" SET \"expiresAt\" = (now() AT TIME ZONE 'UTC') - interval '1 minute' WHERE \"paymentStatus\" = 'pending';"
```

Within a few seconds the worker marks the order `expired` and returns the reserved stock.
Run several workers with `docker compose up -d --scale worker=3`.

## Project structure

```
src/
  app.ts, server.ts, worker.ts   entry points (API and background worker)
  config.ts                      environment validation
  shared/                        errors, input validation
  db/                            Prisma client, seed data
  products/                      product routes
  orders/
    orders.routes.ts             HTTP layer: parse input, call a service, choose a status
    orders.schemas.ts            request schemas (Zod)
    orders.dto.ts                response shape
    domain/                      pure logic (pricing, coupon and price rules), no database
    services/                    one file per use case (create, read, pay, refund)
    jobs/                        background job: order expiry
  notifications/                 email outbox processing, mailer, templates
  test-utils/                    database reset, API helpers for tests
prisma/                          schema, migrations, seed script
web/                             React frontend
docs/                            architecture, decisions, AI usage
```

Dependency rules: `domain` knows nothing about the database or HTTP, `services` know nothing
about Fastify, routes only parse input and format the response. Tests live next to the code
they check.

## Scripts

| Script | Purpose |
|---|---|
| `npm run dev` | API with reload (needs `.env`) |
| `npm run dev:worker` | expiry and email worker with reload |
| `npm test` | all tests (needs `.env.test` and a migrated `orders_test`) |
| `npm run typecheck` | TypeScript check |
| `npm run db:generate` | generate the Prisma client |
| `npm run db:migrate` | create and apply a migration during development |
| `npm run db:deploy` | apply existing migrations |
| `npm run db:seed` | load seed data into an empty database |

## Configuration

| Variable | Default | Meaning |
|---|---|---|
| `DATABASE_URL` | required | PostgreSQL connection string |
| `PORT` | `3000` | API port |
| `FRONTEND_ORIGIN` | `http://localhost:5173` | the only origin allowed by CORS |
| `WORKER_INTERVAL_MS` | `5000` | pause between worker runs |
| `MAIL_FAILURE_RATE` | `0` | probability of a simulated email failure (compose sets `0.3` for the worker) |
| `OUTBOX_MAX_ATTEMPTS` | `5` | attempts before an email becomes `dead` |

The frontend reads `VITE_API_URL` (default `http://localhost:3000`).

## Troubleshooting

- **Ports 3000, 5173 or 5433 are busy:** stop the other process or change the port mapping in `docker-compose.yml`.
- **`npm test` fails with missing tables:** wait until `docker compose ps` shows `migrate` as exited,
  or apply migrations manually:
  `DATABASE_URL=postgres://postgres:postgres@localhost:5433/orders_test npm run db:deploy`.
- **`Cannot find module '../generated/prisma/client.js'`:** run `npm run db:generate`.
- **API container keeps old code after edits:** rebuild with `docker compose up --build -d`.
- **Test database was not created:** `docker/init-test-db.sql` runs only on an empty volume,
  so run `docker compose down -v` once.

## Documentation

- [Architecture and diagram](docs/ARCHITECTURE.md)
- [Decisions, assumptions, limitations, production readiness](docs/DECISIONS.md)
- [AI-assisted development](docs/AI_USAGE.md)
