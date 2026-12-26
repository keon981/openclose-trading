import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { FUBON_BRIDGE_PORT } from './address.ts';

/**
 * Fubon only answers through its own kit, which the server of this app cannot load. This program
 * runs next to it and passes on three questions, under the paths Fugle has them. It has no way to
 * place an order.
 */

interface LoginAnswer {
  isSuccess: boolean;
  message?: string;
}

type Ask = (params: Record<string, string>) => Promise<unknown>;

interface FubonKit {
  apikeyLogin(id: string, key: string, certPath: string, certPassword?: string): LoginAnswer;
  initRealtime(): void;
  marketdata: {
    restClient: { stock: { historical: { candles: Ask }; intraday: { candles: Ask; quote: Ask } } };
  };
}

type Stock = FubonKit['marketdata']['restClient']['stock'];

const KIT = new URL('../.fubon/package.json', import.meta.url);
/** Fubon locks an account after too many failed logins. */
const RETRY_LOGIN_AFTER = 10 * 60_000;
/** A session that is lost, as when the computer slept, is not replaced more often than this. */
const LOGIN_AGAIN_AFTER = 60_000;
const PORT_RETRY = 1000;

class LoginError extends Error {}

let session: { at: number; stock: Stock } | undefined;
let failure: { at: number; reason: string } | undefined;

const loadKit = (): new () => FubonKit => {
  try {
    return createRequire(KIT)('fubon-neo').FubonSDK;
  } catch (error) {
    console.error('The kit of Fubon did not load:', error);
    throw new LoginError('還沒安裝富邦的 SDK。執行 vp run fubon:install 後重新啟動。');
  }
};

const login = (): Stock => {
  const { FUBON_API_KEY, FUBON_CERT_PASSWORD, FUBON_CERT_PATH, FUBON_ID } = process.env;
  const Kit = loadKit();
  const kit = new Kit();
  const answer = kit.apikeyLogin(
    FUBON_ID ?? '',
    FUBON_API_KEY ?? '',
    FUBON_CERT_PATH ?? '',
    FUBON_CERT_PASSWORD || undefined,
  );
  if (!answer.isSuccess) {
    throw new LoginError(`富邦登入失敗：${answer.message ?? '沒有說明原因'}`);
  }
  kit.initRealtime();
  return kit.marketdata.restClient.stock;
};

const getStock = (): Stock => {
  if (session) {
    return session.stock;
  }
  if (failure && Date.now() - failure.at < RETRY_LOGIN_AFTER) {
    throw new LoginError(failure.reason);
  }
  try {
    session = { at: Date.now(), stock: login() };
    failure = undefined;
    return session.stock;
  } catch (error) {
    const reason =
      error instanceof LoginError ? error.message : `富邦登入失敗：${(error as Error).message}`;
    failure = { at: Date.now(), reason };
    throw new LoginError(reason);
  }
};

const readStatus = (answer: unknown): number =>
  answer instanceof Object && 'statusCode' in answer ? Number(answer.statusCode) : 200;

const ask = async (path: string, params: Record<string, string>): Promise<unknown> => {
  const { historical, intraday } = getStock();
  switch (path) {
    case 'historical/candles':
      return historical.candles(params);
    case 'intraday/candles':
      return intraday.candles(params);
    default:
      return intraday.quote(params);
  }
};

const answer = async (url: URL): Promise<{ body: unknown; status: number }> => {
  const [, path, symbol] =
    /^\/(historical\/candles|intraday\/candles|intraday\/quote)\/([^/]+)$/.exec(url.pathname) ?? [];
  if (!path) {
    return { body: {}, status: 404 };
  }
  const params = { ...Object.fromEntries(url.searchParams), symbol: decodeURIComponent(symbol) };
  try {
    let body = await ask(path, params);
    if (
      [401, 403].includes(readStatus(body)) &&
      session &&
      Date.now() - session.at > LOGIN_AGAIN_AFTER
    ) {
      session = undefined;
      body = await ask(path, params);
    }
    return { body, status: readStatus(body) };
  } catch (error) {
    return error instanceof LoginError
      ? { body: { reason: error.message }, status: 401 }
      : { body: { reason: String(error) }, status: 502 };
  }
};

const host = `127.0.0.1:${FUBON_BRIDGE_PORT}`;

const server = createServer((request, response) => {
  // A page elsewhere that has its own name lead here is turned away.
  if (request.method !== 'GET' || request.headers.host !== host) {
    response.writeHead(403).end();
    return;
  }
  void answer(new URL(request.url ?? '/', `http://${host}`)).then(({ body, status }) =>
    response
      .writeHead(status, { 'content-type': 'application/json' })
      .end(JSON.stringify(body ?? {})),
  );
});

const listen = (): void => {
  server.listen(FUBON_BRIDGE_PORT, '127.0.0.1');
};
server.on('error', (error: NodeJS.ErrnoException) => {
  // The one before it may still be on its way out, as when the settings of Vite changed.
  if (error.code !== 'EADDRINUSE') {
    throw error;
  }
  setTimeout(listen, PORT_RETRY);
});
listen();

// The dev server holds the other end: however it goes, this goes with it.
process.stdin.resume().on('end', () => process.exit());
