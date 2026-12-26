import { describe, expect, it, vi } from 'vite-plus/test';

vi.mock('void/env', () => ({ env: {} }));
vi.mock('void/db', () => ({ db: {}, sql: () => undefined }));
vi.mock('void/durable', () => ({ defineDurableState: (options: unknown) => options }));
vi.mock('void-fate/server', () => ({ createVoidFatePublisher: () => ({}) }));
vi.mock('../../fate/live.ts', () => ({ fateStream: {} }));

const { paceBroker } = await import('../../../durable-objects/quote-gateway.ts');

describe('paceBroker', () => {
  it.each([
    [40, 1, { batch: 1, wait: 3000 }],
    [40, 7, { batch: 1, wait: 1500 }],
    [240, 2, { batch: 2, wait: 3000 }],
    [240, 100, { batch: 4, wait: 1000 }],
  ])('should keep to %i requests a minute for %i symbols', (perMinute, count, pace) => {
    expect(paceBroker(perMinute, count)).toEqual(pace);
  });
});
