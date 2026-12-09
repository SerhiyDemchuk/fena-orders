import { prisma } from '../prisma.js';
import { config } from '../config.js';
import type { Mailer } from '../mail/mailer.js';
import { renderOrderConfirmation, type OrderConfirmationPayload } from '../mail/templates.js';

// 10s, 20s, 40s, ... capped at 10 minutes
export function backoffMs(attempts: number): number {
  return Math.min(10_000 * 2 ** (attempts - 1), 10 * 60_000);
}

type Claimed = { id: number; type: string; payload: unknown; attempts: number };

// Atomically claim due rows: one statement, other workers skip locked rows.
async function claimBatch(batchSize: number, lockSeconds: number): Promise<Claimed[]> {
  return prisma.$queryRaw<Claimed[]>`
    UPDATE "Outbox"
    SET "lockedUntil" = (now() AT TIME ZONE 'UTC') + (${lockSeconds}::int * interval '1 second')
    WHERE id IN (
      SELECT id FROM "Outbox"
      WHERE status = 'pending'
        AND "nextAttemptAt" <= (now() AT TIME ZONE 'UTC')
        AND ("lockedUntil" IS NULL OR "lockedUntil" < (now() AT TIME ZONE 'UTC'))
      ORDER BY "nextAttemptAt"
      LIMIT ${batchSize}::int
      FOR UPDATE SKIP LOCKED
    )
    RETURNING id, type, payload, attempts`;
}

function toMessage(row: Claimed) {
  if (row.type !== 'order_confirmation') {
    throw new Error(`Unknown outbox type: ${row.type}`);
  }
  const payload = row.payload as OrderConfirmationPayload;
  const { subject, text } = renderOrderConfirmation(payload);
  // The id is stable across retries, so the receiver can drop duplicates.
  return { to: payload.to, subject, text, idempotencyKey: `outbox-${row.id}` };
}

export async function processOutbox(opts: {
  send: Mailer;
  batchSize?: number;
  lockSeconds?: number;
  maxAttempts?: number;
}): Promise<{ sent: number; failed: number }> {
  const { send, batchSize = 20, lockSeconds = 60, maxAttempts = config.OUTBOX_MAX_ATTEMPTS } = opts;

  const claimed = await claimBatch(batchSize, lockSeconds);
  let sent = 0;
  let failed = 0;

  for (const row of claimed) {
    let error: unknown;
    try {
      await send(toMessage(row));
    } catch (err) {
      error = err;
    }

    // Recording the result is outside try/catch on purpose: a DB error here
    // must not be recorded as a delivery failure.
    if (!error) {
      await prisma.outbox.update({
        where: { id: row.id },
        data: { status: 'sent', sentAt: new Date(), attempts: row.attempts + 1, lockedUntil: null, lastError: null },
      });
      sent++;
    } else {
      const attempts = row.attempts + 1;
      await prisma.outbox.update({
        where: { id: row.id },
        data: {
          attempts,
          status: attempts >= maxAttempts ? 'dead' : 'pending',
          nextAttemptAt: new Date(Date.now() + backoffMs(attempts)),
          lastError: (error instanceof Error ? error.message : String(error)).slice(0, 500),
          lockedUntil: null,
        },
      });
      failed++;
    }
  }

  return { sent, failed };
}