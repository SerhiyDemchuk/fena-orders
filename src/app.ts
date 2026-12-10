import { config } from '@/config.js';
import { ordersRoutes } from '@/orders/orders.routes.js';
import { productsRoutes } from '@/products/products.routes.js';
import { HttpError } from '@/shared/errors.js';
import cors from '@fastify/cors';
import Fastify from 'fastify';

export function buildApp() {
  const app = Fastify({ logger: false });

  app.setNotFoundHandler((_req, reply) => {
    return reply.status(404).send({ error: 'Not found' });
  });

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof HttpError) {
      return reply.status(err.status).send({ error: err.message });
    }
    // Fastify errors (like broken JSON) return with 4xx
    const status = (err as { statusCode?: number }).statusCode;
    if (typeof status === 'number' && status >= 400 && status < 500) {
      return reply.status(status).send({ error: (err as Error).message });
    }
    console.error('Unhandled error:', err);
    return reply.status(500).send({ error: 'Internal server error' });
  });

  // Only the frontend origin may call the API from a browser.
  app.register(cors, { origin: [config.FRONTEND_ORIGIN] });

  app.get('/health', async () => {
    return { status: 'ok' };
  });

  app.register(productsRoutes);
  app.register(ordersRoutes);
  return app;
}