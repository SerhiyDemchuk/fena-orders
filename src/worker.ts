import { config } from '@/config.js';
import { prisma } from '@/db/prisma.js';
import { simulatedMailer } from '@/notifications/mailer.js';
import { processOutbox } from '@/notifications/process-outbox.js';
import { expireOrders } from '@/orders/jobs/expire-orders.js';

let stopping = false;
const stop = () => {
  console.log('Worker stopping...');
  stopping = true;
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

console.log(
  `Expiry worker started (interval ${ config.WORKER_INTERVAL_MS } ms)`);

while (!stopping) {
  try {
    const expired = await expireOrders();
    if (expired > 0) console.log(`Expired ${ expired } order(s)`);
  } catch (err) {
    console.error('Expiry run failed:', err);
  }

  try {
    const { sent, failed } = await processOutbox({ send: simulatedMailer });
    if (sent + failed > 0) console.log(
      `Outbox: sent ${ sent }, failed ${ failed }`);
  } catch (err) {
    console.error('Outbox run failed:', err);
  }

  await sleep(config.WORKER_INTERVAL_MS);
}

await prisma.$disconnect();