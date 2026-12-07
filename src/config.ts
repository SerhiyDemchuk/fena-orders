import { z } from 'zod';

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  PORT: z.coerce.number().int().positive().default(3000),
  WORKER_INTERVAL_MS: z.coerce.number().int().positive().default(5000),
});

export const config = schema.parse(process.env);