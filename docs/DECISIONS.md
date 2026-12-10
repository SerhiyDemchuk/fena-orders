# Decisions, assumptions, limitations

## Key technical decisions

- **PostgreSQL only, no Redis or broker.** Orders, stock and the email outbox must change
  atomically, which a single database gives for free. Row locks (`FOR UPDATE SKIP LOCKED`)
  replace a distributed lock. A real broker would be added when volume requires it.
- **Conditional updates for state changes.** Every transition is
  `UPDATE ... WHERE paymentStatus = <expected>`. No read-then-write, so double clicks,
  retries and the expiry worker cannot corrupt state.
- **Transactional outbox for emails.** The email intent is written in the payment transaction.
  A crash between commit and send cannot lose the email, and payment never waits for the provider.
- **Money as integers (minor units).** Rounding is half-up, applied once for the discount and once
  for VAT, in a pure function covered by unit tests.
- **Order lines are snapshots.** Name, unit price and category are copied, so later product
  changes do not alter old orders.
- **Fastify + Zod.** Every input (body, query, params) is validated at the boundary.
- **Frontend never calculates money.** Totals come from the server, so there is one
  place to fix rounding.

## Business assumptions

1. Delivery country is taken from the customer record. VAT: GB 20%, IE 23%, applied to the
   amount after discount.
2. Prices come from the price list in the customer's order currency. A product without a price
   in that currency cannot be ordered (422). No currency conversion.
3. One coupon per order. It must belong to the customer, must not be expired, and a category
   coupon requires a matching product. The discount applies only to matching lines.
   Coupon codes are case-insensitive.
4. Coupons are reusable (the data has no "used" flag).
5. Stock is reserved at order creation and returned on expiry. Products with
   `allowSellingWhenOutOfStock` can go below zero (pre-order).
6. Refund is full only. Stock is not restocked and counters are not changed on refund.
7. Failed payment attempts keep the order `pending` and can be retried until expiry.
8. A 100% coupon produces a zero-total order that goes through the same payment flow.
9. A customer is identified by email (authentication is out of scope).
10. Duplicate products in one order are rejected (400).

## Known limitations

- No authentication: anyone who knows an email can see its orders.
- Coupons are reusable.
- Payment and expiry compare time using the application clock in the payment
  request, while the worker uses the database clock.
- Email retries have no jitter, so a mass failure produces synchronised retries.
- The expiry loop and the outbox loop share one worker process.
- The frontend polls every 5 seconds instead of using push updates.
- The image runs TypeScript through `tsx` and contains dev dependencies.
- Concurrency of the deadlock-prone case (opposite item order) is prevented by sorting,
  not covered by a deterministic test.
- Pagination is a simple `limit`, no cursor.

## Production readiness

**Infrastructure**: managed PostgreSQL with backups and a replica, load balancer with health checks,
a container orchestrator with rolling deploys, secrets manager instead of `.env` files,
HTTPS termination, CDN for the frontend.

**Reliability**: replace the table-based queue with a broker (or keep the outbox and publish
to a queue), add jitter and a dead-letter alert, separate the expiry and email workers, run
migrations as a deployment step, add a `CHECK` constraint for coupon percentage.

**Security**: authentication and authorisation for customers, rate limiting, request size limits,
audit log for refunds, dependency scanning.

**Observability**: structured logs with request ids, metrics (orders, payment failures,
outbox lag, dead emails), alerts on stuck outbox rows and growing expiry backlog.

**Quality**: CI pipeline (typecheck, tests, build), multi-stage production image,
load test of the stock reservation path, contract tests with the real payment and email providers.