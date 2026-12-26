import { createHash, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import { createRequire } from 'node:module';
import { FUBON_BRIDGE_PORT, FUBON_TOKEN_HEADER } from './address.ts';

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

export type Stock = FubonKit['marketdata']['restClient']['stock'];

const KIT = new URL('../.fubon/package.json', import.meta.url);
/** Fubon locks an account after too many failed logins. */
const RETRY_LOGIN_AFTER = 10 * 60_000;
/** A session that is lost, as when the computer slept, is not replaced more often than this. */
const LOGIN_AGAIN_AFTER = 60_000;
const PORT_RETRY = 1000;
/** The kit puts the symbol into an address as it is, so nothing else may pass for one. */
const SYMBOL = /^[0-9A-Z]{4,6}$/;
const PARAMS = ['adjusted', 'from', 'sort', 'timeframe', 'to'];

interface Session {
  at: number;
  stock: Stock;
}

interface Answer {
  body: unknown;
  status: number;
}

class LoginError extends Error {}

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

const readStatus = (answer: unknown): number => {
  const status =
    answer instanceof Object && 'statusCode' in answer ? Number(answer.statusCode) : 200;
  return Number.isInteger(status) && status >= 200 && status <= 599 ? status : 502;
};

/** What is asked for; undefined when it is none of the three questions, or not put as one. */
const readQuestion = (
  address: string,
): { params: Record<string, string>; path: string } | undefined => {
  try {
    const { pathname, searchParams } = new URL(address, `http://${host}`);
    const [, path, code] =
      /^\/(historical\/candles|intraday\/candles|intraday\/quote)\/([^/]+)$/.exec(pathname) ?? [];
    const symbol = decodeURIComponent(code ?? '');
    if (!path || !SYMBOL.test(symbol)) {
      return undefined;
    }
    const params = [...searchParams].filter(([name]) => PARAMS.includes(name));
    return { params: { ...Object.fromEntries(params), symbol }, path };
  } catch {
    return undefined;
  }
};

const ask = async (
  { historical, intraday }: Stock,
  path: string,
  params: Record<string, string>,
): Promise<unknown> => {
  switch (path) {
    case 'historical/candles':
      return historical.candles(params);
    case 'intraday/candles':
      return intraday.candles(params);
    default:
      return intraday.quote(params);
  }
};

const hash = (text: string): Buffer => createHash('sha256').update(text).digest();

const host = `127.0.0.1:${FUBON_BRIDGE_PORT}`;

/** The bridge, not yet listening. It answers nobody without the token. */
export const createBridge = (token: string, logIn: () => Stock): Server => {
  if (!token) {
    throw new Error('The bridge to Fubon needs a token. The dev server starts it with one.');
  }
  let session: Session | undefined;
  let failure: { at: number; reason: string } | undefined;

  const getSession = (): Session => {
    if (session) {
      return session;
    }
    if (failure && Date.now() - failure.at < RETRY_LOGIN_AFTER) {
      throw new LoginError(failure.reason);
    }
    try {
      session = { at: Date.now(), stock: logIn() };
      failure = undefined;
      return session;
    } catch (error) {
      const reason =
        error instanceof LoginError ? error.message : `富邦登入失敗：${(error as Error).message}`;
      failure = { at: Date.now(), reason };
      throw new LoginError(reason);
    }
  };

  const answer = async (address: string): Promise<Answer> => {
    const question = readQuestion(address);
    if (!question) {
      return { body: {}, status: 400 };
    }
    const { params, path } = question;
    try {
      const used = getSession();
      let body = await ask(used.stock, path, params);
      if ([401, 403].includes(readStatus(body))) {
        // Of the requests refused together, the first logs in again and the others use its session.
        if (session === used && Date.now() - used.at > LOGIN_AGAIN_AFTER) {
          session = undefined;
        }
        if (session !== used) {
          body = await ask(getSession().stock, path, params);
        }
      }
      return { body, status: readStatus(body) };
    } catch (error) {
      return error instanceof LoginError
        ? { body: { reason: error.message }, status: 401 }
        : { body: { reason: String(error) }, status: 502 };
    }
  };

  const expected = hash(token);
  /** A page elsewhere is turned away, even one that has its own name lead here. */
  const isOurs = (headers: IncomingHttpHeaders): boolean => {
    const given = headers[FUBON_TOKEN_HEADER];
    return (
      headers.host === host &&
      headers.origin === undefined &&
      ['none', 'same-origin', undefined].includes(headers['sec-fetch-site']) &&
      typeof given === 'string' &&
      timingSafeEqual(hash(given), expected)
    );
  };

  return createServer((request, response) => {
    if (request.method !== 'GET' || !isOurs(request.headers)) {
      response.writeHead(403).end();
      return;
    }
    answer(request.url ?? '/')
      .then(({ body, status }) => {
        const text = JSON.stringify(body ?? {});
        response.writeHead(status, { 'content-type': 'application/json' }).end(text);
      })
      .catch((error: unknown) => {
        console.error('The bridge to Fubon could not answer:', error);
        if (!response.headersSent) {
          response.writeHead(500);
        }
        response.end();
      });
  });
};

if (import.meta.main) {
  const server = createBridge(process.env.FUBON_BRIDGE_TOKEN ?? '', login);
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
}
