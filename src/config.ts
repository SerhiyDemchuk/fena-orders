import { z } from 'zod';

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  PORT: z.coerce.number().int().positive().default(3000),
  WORKER_INTERVAL_MS: z.coerce.number().int().positive().default(5000),
  MAIL_FAILURE_RATE: z.coerce.number().min(0).max(1).default(0),
  OUTBOX_MAX_ATTEMPTS: z.coerce.number().int().min(1).default(5),
  FRONTEND_ORIGIN: z.string().default('http://localhost:5173'),
});

export const config = schema.parse(process.env);