import { z } from 'zod';

export const createOrderSchema = z
  .object({
    email: z.string().trim().toLowerCase().email().max(254),
    items: z
      .array(
        z.object({
          productId: z.string().min(1),
          quantity: z.number().int().min(1).max(100),
        }),
      )
      .min(1)
      .max(50),
    couponCode: z.string().trim().toUpperCase().min(1).max(50).optional(),
  })
  .strict()
  .refine((v) => new Set(v.items.map((i) => i.productId)).size === v.items.length, {
    message: 'Duplicate products in items',
    path: ['items'],
  });

export type CreateOrderInput = z.infer<typeof createOrderSchema>;

const emailSchema = z.string().trim().toLowerCase().email().max(254);

export const listOrdersQuerySchema = z
  .object({
    email: emailSchema,
    limit: z.coerce.number().int().min(1).max(100).default(50),
    paymentStatus: z.enum(['pending', 'paid', 'expired', 'refunded']).optional(),
  })
  .strict();

export type ListOrdersQuery = z.infer<typeof listOrdersQuerySchema>;

export const getOrderQuerySchema = z.object({ email: emailSchema }).strict();

export const orderIdParamsSchema = z.object({ id: z.uuid() }).strict();

export const paymentBodySchema = z
  .object({
    email: emailSchema,
    outcome: z.enum(['success', 'failure']),
  })
  .strict();

export const refundBodySchema = z.object({ email: emailSchema }).strict();
