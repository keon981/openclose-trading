import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv, type Plugin } from 'vite-plus';

const BRIDGE = fileURLToPath(new URL('./bridge.ts', import.meta.url));
/** The kit writes its logs to where it runs. */
const FOLDER = fileURLToPath(new URL('../.fubon/', import.meta.url));

/** All the bridge is told: what it logs in with, and none of the other keys of this app. */
export const getBridgeEnv = (
  { FUBON_API_KEY, FUBON_CERT_PASSWORD = '', FUBON_CERT_PATH, FUBON_ID }: Record<string, string>,
  { root, token }: { root: string; token: string },
): Record<string, string> => ({
  FUBON_API_KEY,
  FUBON_BRIDGE_TOKEN: token,
  FUBON_CERT_PASSWORD,
  FUBON_CERT_PATH: resolve(root, FUBON_CERT_PATH),
  FUBON_ID,
});

/** Runs the bridge to Fubon for as long as the dev server, if there is a key. */
export const fubonBridge = (token = randomBytes(32).toString('hex')): Plugin => ({
  apply: 'serve',
  // For the server alone: a define of the whole app would be sent to the browser.
  config: () => ({
    environments: {
      void_worker: { define: { __FUBON_BRIDGE_TOKEN__: JSON.stringify(token) } },
    },
  }),
  configureServer({ config, httpServer }) {
    const keys = loadEnv(config.mode, config.envDir || config.root, 'FUBON_');
    if (!keys.FUBON_ID || !keys.FUBON_API_KEY || !keys.FUBON_CERT_PATH) {
      return;
    }
    mkdirSync(FOLDER, { recursive: true });
    const bridge = spawn(process.execPath, [BRIDGE], {
      cwd: FOLDER,
      env: getBridgeEnv(keys, { root: config.root, token }),
      stdio: ['pipe', 'inherit', 'inherit'],
    });
    bridge.on('error', (error) => config.logger.error(`Fubon's bridge did not start: ${error}`));
    httpServer?.once('close', () => bridge.kill());
  },
  name: 'fubon-bridge',
});
