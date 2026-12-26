import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv, type Plugin } from 'vite-plus';

const BRIDGE = fileURLToPath(new URL('./bridge.ts', import.meta.url));
/** The kit writes its logs to where it runs. */
const FOLDER = fileURLToPath(new URL('../.fubon/', import.meta.url));

/** Runs the bridge to Fubon for as long as the dev server, if there is a key. */
export const fubonBridge = (): Plugin => ({
  apply: 'serve',
  configureServer({ config, httpServer }) {
    const keys = loadEnv(config.mode, config.envDir || config.root, 'FUBON_');
    if (!keys.FUBON_ID || !keys.FUBON_API_KEY || !keys.FUBON_CERT_PATH) {
      return;
    }
    mkdirSync(FOLDER, { recursive: true });
    const bridge = spawn(process.execPath, [BRIDGE], {
      cwd: FOLDER,
      env: {
        ...process.env,
        ...keys,
        FUBON_CERT_PATH: resolve(config.root, keys.FUBON_CERT_PATH),
      },
      stdio: ['pipe', 'inherit', 'inherit'],
    });
    bridge.on('error', (error) => config.logger.error(`Fubon's bridge did not start: ${error}`));
    httpServer?.once('close', () => bridge.kill());
  },
  name: 'fubon-bridge',
});
