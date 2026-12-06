import type { FastifyInstance } from 'fastify';
import { validate } from '../validate.js';
import {
  createOrderSchema,
  getOrderQuerySchema,
  listOrdersQuerySchema,
  orderIdParamsSchema, paymentBodySchema,
} from './orders.schemas.js';
import {
  createOrder,
  getOrder,
  listOrders,
  payOrder,
} from './orders.service.js';

export async function ordersRoutes(app: FastifyInstance) {
  // to create order
  app.post('/orders', async (req, reply) => {
    const input = validate(createOrderSchema, req.body);
    const order = await createOrder(input);
    return reply.status(201).send(order);
  });

  // to get list of orders
  app.get('/orders', async (req) => {
    const { email, limit } = validate(listOrdersQuerySchema, req.query);
    return listOrders(email, limit);
  });

  // to get product from order
  app.get('/orders/:id', async (req) => {
    const { id } = validate(orderIdParamsSchema, req.params);
    const { email } = validate(getOrderQuerySchema, req.query);
    return getOrder(email, id);
  });

  // to make payment
  app.post('/orders/:id/payments', async (req) => {
    const { id } = validate(orderIdParamsSchema, req.params);
    const { email, outcome } = validate(paymentBodySchema, req.body);
    return payOrder(email, id, outcome);
  });
}