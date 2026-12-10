import {
  createOrderSchema,
  getOrderQuerySchema,
  listOrdersQuerySchema,
  orderIdParamsSchema,
  paymentBodySchema,
  refundBodySchema,
} from '@/orders/orders.schemas.js';
import { createOrder } from '@/orders/services/create-order.js';
import { payOrder } from '@/orders/services/pay-order.js';
import { getOrder, listOrders } from '@/orders/services/read-orders.js';
import { refundOrder } from '@/orders/services/refund-order.js';
import { validate } from '@/shared/validate.js';
import type { FastifyInstance } from 'fastify';

export async function ordersRoutes (app: FastifyInstance) {
  // to create order
  app.post('/orders', async (req, reply) => {
    const input = validate(createOrderSchema, req.body);
    const order = await createOrder(input);
    return reply.status(201).send(order);
  });

  // to get list of orders
  app.get('/orders', async (req) => {
    const { email, ...filters } = validate(listOrdersQuerySchema, req.query);
    return listOrders(email, filters);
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

  // to refund
  app.post('/orders/:id/refund', async (req) => {
    const { id } = validate(orderIdParamsSchema, req.params);
    const { email } = validate(refundBodySchema, req.body);
    return refundOrder(email, id);
  });
}