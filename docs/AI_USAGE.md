
# AI-assisted development

I used Claude as a pair-programming partner and reviewer: it explained concepts and proposed designs; I implemented, ran and challenged them.
I only accepted solutions I could understand and verify.

| Stage | Use |
|---|---|
| Requirements | Identified hidden problems and drafted assumptions before coding |
| Research | Compared architectural and technology options |
| Implementation | Proposed code incrementally; I implemented and adjusted it |
| Review & debugging | Reviewed code, analysed errors and suggested tests |

## Examples

**1. Requirements first.** I asked for an evaluation of the assessment, not for code.
The answer identified hidden issues: money rounding, missing prices in a currency, vague
coupon rules, a race for the last unit, payment vs expiry race, customer counters, and
the transactional outbox for emails. That list became `docs/DECISIONS.md`.

**2. Testing the tests.** I asked AI to suggest which protections to remove and predict
which tests should fail. I then removed them and ran the suite.
Moving the customer counter update out of the payment transaction broke **no** test,
because my tests never failed in the middle of a write. I added tests that install a
temporary database `CHECK` constraint to force a mid-transaction failure.
Tests with two workers stayed green without `SKIP LOCKED` (tiny race window), so I
strengthened them and documented the lock as a reasoned decision.

**3. Where the AI was wrong or unsure.** It claimed a `Math.round` replacement would
be caught by `.5` tests; my tests stayed green and it corrected itself (the two
approaches are equivalent for the current integer input constraints, so the helper
guards against future changes). On Prisma 8 (release candidate), `prisma init`
generated an unfamiliar API; the assistant admitted uncertainty, and I rolled back
to stable Prisma 7 after checking the documentation.

## What I verified myself

I ran the full flow by hand (failed and successful payment, refund, expiry with the
worker stopped and started, three workers, restarting a worker), read the generated
migrations, calculated expected totals by hand, and ran the setup in a clean clone
with `docker compose down -v`, which exposed an unmigrated test database that I fixed.
