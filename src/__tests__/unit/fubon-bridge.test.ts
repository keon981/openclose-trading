import { request, type OutgoingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { createBridge, type Stock } from '../../../fubon/bridge.ts';

const TOKEN = 'token';
const OURS = { host: '127.0.0.1:6011', 'x-fubon-bridge-token': TOKEN };
const HOUR = 60 * 60_000;

let server: Server;

const createStock = (answer: (params: Record<string, string>) => Promise<unknown>) => {
  const ask = vi.fn(answer);
  const stock: Stock = { historical: { candles: ask }, intraday: { candles: ask, quote: ask } };
  return { ask, stock };
};

const start = async (logIn: () => Stock): Promise<void> => {
  server = createBridge(TOKEN, logIn);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
};

const get = (
  path: string,
  { headers = OURS, method = 'GET' }: { headers?: OutgoingHttpHeaders; method?: string } = {},
): Promise<{ body: string; status?: number }> =>
  new Promise((resolve, reject) => {
    const { port } = server.address() as AddressInfo;
    request({ headers, host: '127.0.0.1', method, path, port }, (response) => {
      let body = '';
      response.on('data', (chunk) => (body += chunk));
      response.on('end', () => resolve({ body, status: response.statusCode }));
    })
      .on('error', reject)
      .end();
  });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
});

afterEach(() => {
  vi.useRealTimers();
  server.close();
});

describe('who the bridge answers', () => {
  it.each([
    ['no token', { host: OURS.host }],
    ['a wrong token', { ...OURS, 'x-fubon-bridge-token': 'other' }],
    ['another host', { ...OURS, host: 'evil.example:6011' }],
    ['a page elsewhere', { ...OURS, origin: 'https://evil.example' }],
    ['a page of this app', { ...OURS, origin: 'http://localhost:6001' }],
    ['a cross-site request', { ...OURS, 'sec-fetch-site': 'cross-site' }],
    ['a same-site request', { ...OURS, 'sec-fetch-site': 'same-site' }],
  ])('should turn away %s', async (_, headers) => {
    const logIn = vi.fn(() => createStock(async () => ({})).stock);
    await start(logIn);
    expect((await get('/intraday/quote/2330', { headers })).status).toBe(403);
    expect(logIn).not.toHaveBeenCalled();
  });

  it('should turn away anything but a question', async () => {
    await start(() => createStock(async () => ({})).stock);
    expect((await get('/intraday/quote/2330', { method: 'POST' })).status).toBe(403);
  });

  it('should not run without a token', async () => {
    await start(() => createStock(async () => ({})).stock);
    expect(() => createBridge('', () => createStock(async () => ({})).stock)).toThrow('token');
  });
});

describe('what the bridge passes on', () => {
  it.each(['2330', '00981A', 'IX0001', '%32330'])('should ask for %s', async (code) => {
    const { ask, stock } = createStock(async () => ({ data: [] }));
    await start(() => stock);
    const answer = await get(`/historical/candles/${code}?timeframe=D&symbol=x&other=1`);
    expect(answer).toEqual({ body: '{"data":[]}', status: 200 });
    expect(ask).toHaveBeenCalledWith({ symbol: decodeURIComponent(code), timeframe: 'D' });
  });

  it.each([
    '/intraday/quote/2330%2F..%2Ftickers',
    '/intraday/quote/2330%3Ftype%3Dx',
    '/intraday/quote/..%2Fx',
    '/intraday/quote/%',
    '/intraday/quote/%E0%A4%A',
    '/intraday/quote/2330%0A',
    '/intraday/quote/%5ETWII',
    '/intraday/quote/',
    '/intraday/trades/2330',
    '//',
  ])('should refuse %s and keep running', async (path) => {
    const { ask, stock } = createStock(async () => ({}));
    await start(() => stock);
    expect((await get(path)).status).toBe(400);
    expect(ask).not.toHaveBeenCalled();
    expect((await get('/intraday/quote/2330')).status).toBe(200);
  });

  it.each([
    [404, 404],
    ['429', 429],
    [0, 502],
    [99, 502],
    [1000, 502],
    ['oops', 502],
  ])('should answer a status of %s with %i', async (statusCode, status) => {
    await start(() => createStock(async () => ({ statusCode })).stock);
    expect((await get('/intraday/quote/2330')).status).toBe(status);
  });

  it('should outlive an answer that cannot be written, and a failed question', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { ask, stock } = createStock(async () => ({}));
    ask.mockResolvedValueOnce({ volume: 1n }).mockRejectedValueOnce(new Error('offline'));
    await start(() => stock);
    expect((await get('/intraday/quote/2330')).status).toBe(500);
    expect((await get('/intraday/quote/2330')).status).toBe(502);
    expect((await get('/intraday/quote/2330')).status).toBe(200);
    log.mockRestore();
  });
});

describe('the session with Fubon', () => {
  it('should log in again once for all the requests refused together', async () => {
    const refusals: (() => void)[] = [];
    const lost = createStock(
      () => new Promise((resolve) => refusals.push(() => resolve({ statusCode: 401 }))),
    );
    const fresh = createStock(async () => ({ closePrice: 1 }));
    const logIn = vi.fn(() => fresh.stock).mockReturnValueOnce(lost.stock);
    await start(logIn);
    const answers = ['2330', '2317', '2454'].map((code) => get(`/intraday/quote/${code}`));
    await vi.waitFor(() => expect(refusals).toHaveLength(3));
    vi.setSystemTime(Date.now() + HOUR);
    // One after another, so the last is refused once the new session is already in use.
    for (const [index, refuse] of refusals.entries()) {
      refuse();
      await vi.waitFor(() => expect(fresh.ask).toHaveBeenCalledTimes(index + 1));
    }
    expect((await Promise.all(answers)).map(({ status }) => status)).toEqual([200, 200, 200]);
    expect(logIn).toHaveBeenCalledTimes(2);
  });

  it('should pass on the refusal of a session just begun', async () => {
    const logIn = vi.fn(() => createStock(async () => ({ statusCode: 401 })).stock);
    await start(logIn);
    expect((await get('/intraday/quote/2330')).status).toBe(401);
    expect(logIn).toHaveBeenCalledTimes(1);
  });

  it('should not try a failed login again at once', async () => {
    const logIn = vi.fn((): Stock => {
      throw new Error('locked');
    });
    await start(logIn);
    for (const code of ['2330', '2317']) {
      const { body, status } = await get(`/intraday/quote/${code}`);
      expect(status).toBe(401);
      expect(body).toContain('locked');
    }
    expect(logIn).toHaveBeenCalledTimes(1);
  });
});
