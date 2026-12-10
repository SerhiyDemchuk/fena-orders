# Orders module

Orders for an e-commerce project: order creation with VAT and coupons, simulated payments,
automatic expiry, simulated refunds and confirmation emails.

Stack: Node.js 24, TypeScript, Fastify, PostgreSQL, Prisma, Zod, Vitest, React + Vite.

## Quick start

Requirements: Docker with Compose, Node.js 24.

```bash
docker compose up --build -d     # database, migrations, seed, API (:3000), worker
cd web && npm install && npm run dev   # frontend on http://localhost:5173
```

The one-shot `migrate` service migrates `orders` and `orders_test` and seeds `orders`.
Reset everything: `docker compose down -v`.

## Tests

```bash
npm install
npm run setup          # copies .env.example and .env.test.example
npm run db:generate
npm test
```

Test files run sequentially because they share the `orders_test` database.
Pricing and rules are tested without a database; orders, payments, refunds, expiry and the
email outbox are tested against PostgreSQL, including concurrent requests.

## Seed data

- Customers: `alice@example.com` (GB, GBP), `bob@example.com` (IE, EUR), `carol@example.com` (GB, EUR)
- Alice's coupons: `SAVE10` (10%), `FURN15` (15%, furniture), `OLD20` (expired). Bob has `SAVE10`.
- Edge-case products: `prod_giftcard` (GBP price only), `prod_desk` (1 in stock),
  `prod_lamp` (pre-order), `prod_monitor` (out of stock, not sellable).

## API

| Method | Path | Description |
|---|---|---|
| GET | `/products` | product list |
| POST | `/orders` | `{ email, items: [{ productId, quantity }], couponCode? }` |
| GET | `/orders?email=&paymentStatus=&limit=` | customer's orders, newest first |
| GET | `/orders/:id?email=` | order details |
| POST | `/orders/:id/payments` | `{ email, outcome: "success" \| "failure" }` |
| POST | `/orders/:id/refund` | `{ email }`, full refund of a paid order |

Errors: `{ "error": "message" }` with 400 (invalid input), 404, 409 (conflicting state),
422 (business rule, e.g. no price in the order currency).

Lifecycle: `pending` → `paid` → `refunded`, or `pending` → `expired` after 10 minutes.

## Try it

```bash
curl -s -X POST localhost:3000/orders -H "Content-Type: application/json" \
  -d '{"email":"alice@example.com","items":[{"productId":"prod_sofa","quantity":1}]}'
docker compose logs -f worker    # emails (30% simulated failures are retried)
docker compose up -d --scale worker=3
```

To see expiry quickly, move an unpaid order's deadline into the past:

```bash
docker compose exec db psql -U postgres -d orders -c \
  "UPDATE \"Order\" SET \"expiresAt\" = (now() AT TIME ZONE 'UTC') - interval '1 minute' WHERE \"paymentStatus\" = 'pending';"
```

## Structure

```
src/
  app.ts, server.ts, worker.ts   entry points
  shared/  db/  products/        errors and validation, Prisma client, product routes
  orders/                        routes, schemas, domain/ (pure logic), services/, jobs/ (expiry)
  notifications/                 email outbox processing, mailer, templates
  test-utils/                    test helpers
prisma/  web/  docs/
```

## Troubleshooting

- Busy ports 3000, 5173 or 5433: stop the other process or change the mapping in `docker-compose.yml`.
- `npm test` fails with missing tables: wait until `migrate` has exited (`docker compose ps`).
- `Cannot find module '../generated/prisma/client.js'`: run `npm run db:generate`.
- API serves old code: `docker compose up --build -d`.

## More

[Architecture](docs/ARCHITECTURE.md) · [Decisions and limitations](docs/DECISIONS.md) · [AI usage](docs/AI_USAGE.md)
