# AI-assisted development

I used an AI assistant (Claude) throughout the assessment as a pair-programming partner
and reviewer. The working mode was step by step: the assistant explained a concept and
proposed a design, and I implemented it, ran it, broke it on purpose and questioned the result.
I did not accept anything I could not explain.

## Where AI helped

| Stage | How AI was used |
|---|---|
| Requirements analysis | Reviewed the assessment text, listed hidden problems and missing rules, drafted an assumptions document before any code |
| Research | Compared options (queue vs outbox table, Prisma versions, Fastify vs hand-written router) and checked current documentation |
| Implementation | AI proposed implementation approaches and code snippets incrementally. I reviewed the suggestions, implemented or adapted them, ran the code and verified the behavior before moving forward.|
| Review and validation | Reviewed my code, found missing validation and ordering bugs, suggested tests |
| Finding problems | Helped read logs and error messages, and suggested ways to break my own code to test the tests |

Before this assessment I had also used AI for a structured self-study of Node.js back-end
development (HTTP from scratch, middleware, PostgreSQL, validation, JWT, testing).
Several patterns used here (layers, schema validation at the boundary, HTTP-level tests
that do not depend on the implementation) come from that.

## Examples

### 1. Analysing the requirements before writing code

I shared the assessment text and asked for an honest evaluation, not for code:

> "Wait, first evaluate the file. I received a technical test. Evaluate it and give your opinion."

The answer pointed out the problems hidden between the lines, which became the
skeleton of `docs/DECISIONS.md`:

- money must be integers, with one rounding rule, and discount must be applied before VAT;
- a product may have no price in the customer's currency;
- coupon rules are not defined (expiry, category, which lines are discounted, reuse);
- two customers can buy the last unit at the same time (needs a conditional update, not read-then-write);
- payment and expiry can race; a state machine is needed;
- `completedOrdersCount` and `abandonedOrdersCount` imply the counters must be maintained;
- "email must not delay payment" and "must not be lost" point to a transactional outbox.

I then asked for a draft of assumptions and a data model first, changed what I disagreed with,
and only after that started to write code. The draft also proposed a day-by-day plan,
which I followed with a spare day at the end.

### 2. Testing the tests: breaking the code on purpose

I used AI to challenge my implementation: for each concurrency-sensitive piece, I asked it to suggest which protection to remove, predict which test should fail, and then verify that prediction experimentally.

### 3. Where I disagreed with the AI, and it was wrong or unsure

- **Rounding.** I was told that replacing my integer rounding helper with `Math.round` would
  be caught by tests if I added suitable `.5` cases. It was not: I reported that the tests 
  stayed green, and the assistant corrected itself. For the current input constraints (positive 
  integer amounts and percentages), the two approaches produce equivalent results. The helper 
  therefore provides an explicit rounding policy and protects against future changes to the 
  input domain, rather than fixing an existing bug. I kept it with a comment.
- **Prisma 8.** The first plan assumed the classic Prisma API. Running `prisma init` on the
  release candidate generated a different model (`contract.prisma`, a different client API,
  agent "skills" files, and a post-install hook). The assistant read the generated file and
  the documentation, said it was not confident about the new API, and recommended the stable
  Prisma 7 for a project that will be reviewed. I rolled back and used Prisma 7.
- **Test expectations.** A few tests I was given passed by coincidence or compared a value
  with itself. I noticed them when a mutation did not fail them and changed them to compare
  against independently calculated numbers.

### 4. A contract mismatch found by a strict schema

The orders page filter returned `400 Unrecognized key: "paymentStatus"`. Request schemas use
`.strict()`, so the backend refused a field it did not support instead of silently ignoring it.
The cause was a missing field in the list schema, not a frontend bug. I added the filter,
tests (including a check that the filter never leaks another customer's orders) and
improved the error message to name the source (`query` instead of `body`).

### 5. A clean-machine check that found real problems

I ran `docker compose down -v` followed by a rebuild and then the README steps in a fresh
clone. It exposed that the test database was created empty, so every test failed with
"relation does not exist". The fix was to make the `migrate` service migrate both databases.
Logs of the failing container led to the cause; the lesson is that the setup must not depend
on state left on my machine.

## What I verified myself

- Ran the whole flow by hand: create an order, fail a payment, pay, refund, expire an order
  with the worker stopped and started, run three workers, restart a worker mid-processing.
- Read every generated SQL migration.
- Calculated expected totals and rounding by hand instead of copying values from the code under test.
- Checked the documentation for Prisma versions and Postgres locking behaviour instead of relying on memory.
- Reproduced each failure mode described in `docs/DECISIONS.md` before listing it as a limitation.
- Ran the setup instructions in a clean clone.

## Conclusion

AI accelerated the development process, helped explore architectural alternatives and challenged my assumptions. However, implementation decisions, verification of correctness and responsibility for the final result remained mine.

My goal was not to maximize the amount of AI-generated code, but to use AI to improve the quality of engineering decisions and reduce the time spent exploring and validating solutions.