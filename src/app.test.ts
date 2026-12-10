import { buildApp } from '@/app.js';
import { prisma } from '@/db/prisma.js';
import { resetDb } from '@/test-helpers.js';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

beforeEach(async () => {
  await resetDb();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('GET /health', () => {
  it('returns 200 и status ok', async () => {
    const app = buildApp();
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok' });
    await app.close();
  });
});

describe('GET /products', () => {
  it('return products', async () => {
    const app = buildApp();
    const res = await app.inject({ method: 'GET', url: '/products' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toHaveLength(6);

    const sofa = res.json().find((p: { id: string }) => p.id === 'prod_sofa');
    expect(sofa.priceList).toEqual({ gbpMinor: 49900, eurMinor: 57900 });
    await app.close();
  });

  it('product with no price in EUR has no field eurMinor', async () => {
    const app = buildApp();
    const res = await app.inject({ method: 'GET', url: '/products' });
    const gift = res.json().find((p: { id: string }) => p.id === 'prod_giftcard');
    expect(gift.priceList).toEqual({ gbpMinor: 2500 });
    await app.close();
  });
});

describe('error formats', () => {
  it('404 in our format', async () => {
    const app = buildApp();
    const res = await app.inject({ method: 'GET', url: '/nope' });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: 'Not found' });
    await app.close();
  });
});

describe('CORS', () => {
  it('answers preflight for the frontend origin', async () => {
    const app = buildApp();
    const res = await app.inject({
      method: 'OPTIONS',
      url: '/orders',
      headers: {
        origin: 'http://localhost:5173',
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type',
      },
    });
    expect(res.statusCode).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    await app.close();
  });

  it('does not allow a foreign origin', async () => {
    const app = buildApp();
    const res = await app.inject({
      method: 'GET',
      url: '/products',
      headers: { origin: 'http://evil.example' },
    });
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
    await app.close();
  });
});