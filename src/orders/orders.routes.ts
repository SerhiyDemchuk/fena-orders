import type { FastifyInstance } from 'fastify';
import { validate } from '../validate.js';
import { createOrderSchema } from './orders.schemas.js';
import { createOrder } from './orders.service.js';

export async function ordersRoutes(app: FastifyInstance) {
  app.post('/orders', async (req, reply) => {
    const input = validate(createOrderSchema, req.body);
    const order = await createOrder(input);
    return reply.status(201).send(order);
  });
}