
# Decisions, assumptions, limitations

## Key decisions

- **PostgreSQL only.** Transactions keep order, stock and outbox changes atomic; row locks coordinate workers.
- **Conditional state updates** (`UPDATE ... WHERE status = <expected>`) prevent conflicting transitions.
- **Transactional outbox.** Email intent is committed with payment; delivery is asynchronous and at-least-once, with a stable idempotency key.
- **Money in integer minor units**, with half-up rounding for discount and VAT.
- **Order lines are snapshots** of product name, price and category.
- **Fastify + Zod:** inputs are validated at the API boundary; the frontend never calculates money.

## Assumptions

1. Delivery country comes from the customer. VAT: GB 20%, IE 23%, applied after discount.
2. Prices use the customer's currency; products without a matching price cannot be ordered (422). No conversion.
3. One customer-owned, non-expired coupon per order. Category coupons apply only to matching lines. Codes are case-insensitive.
4. Coupons are reusable (no usage tracking in the data model).
5. Stock is reserved at order creation and restored on expiry; pre-order products may have negative stock.
6. Refunds are full only; stock and counters are unchanged.
7. Failed payments keep orders `pending` and can be retried until expiry.
8. Customers are identified by email; authentication is out of scope.
9. Duplicate products in one order are rejected (400).
10. A 100% coupon produces a zero-total order using the same payment flow.

## Known limitations

- No authentication: anyone who knows an email can see its orders.
- Payment uses the application clock; the worker uses the database clock.
- Email retries have no jitter; expiry and email loops share one worker process.
- The frontend polls every 5 seconds; pagination has no cursor.
- The Docker image runs TypeScript through `tsx` and includes dev dependencies.
- Deadlocks from opposite item ordering are mitigated by sorting; no deterministic test covers this case.

## Production readiness

- **Infrastructure:** managed PostgreSQL with backups, replication and failover; load balancer, orchestrator, secrets manager, HTTPS, CDN.
- **Reliability:** publish outbox events to a message broker; add jitter, dead-letter handling and alerts; separate workers; run migrations during deployment; add a coupon percentage `CHECK` constraint.
- **Security:** authentication, authorisation, rate limiting and refund audit log.
- **Observability and quality:** structured logs, metrics, CI pipeline and multi-stage production image.
