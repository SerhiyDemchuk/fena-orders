import type { FastifyInstance } from 'fastify';
import { validate } from '../validate.js';
import {
  createOrderSchema,
  getOrderQuerySchema,
  listOrdersQuerySchema,
  orderIdParamsSchema,
} from './orders.schemas.js';
import { createOrder, getOrder, listOrders } from './orders.service.js';

export async function ordersRoutes(app: FastifyInstance) {
  app.post('/orders', async (req, reply) => {
    const input = validate(createOrderSchema, req.body);
    const order = await createOrder(input);
    return reply.status(201).send(order);
  });

  app.get('/orders', async (req) => {
    const { email, limit } = validate(listOrdersQuerySchema, req.query);
    return listOrders(email, limit);
  });

  app.get('/orders/:id', async (req) => {
    const { id } = validate(orderIdParamsSchema, req.params);
    const { email } = validate(getOrderQuerySchema, req.query);
    return getOrder(email, id);
  });
}
