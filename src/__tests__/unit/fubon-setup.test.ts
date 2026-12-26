import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite-plus';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { unpackKit } from '../../../fubon/install.ts';
import { fubonBridge, getBridgeEnv } from '../../../fubon/vite-plugin.ts';

const ARCHIVE = 'fubon-neo-2.5.0.tgz';

let folder: string;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'fubon-test-'));
});

afterEach(() => rmSync(folder, { recursive: true }));

describe('getBridgeEnv', () => {
  it('should pass on what the login needs and nothing else', () => {
    const keys = {
      FUBON_API_KEY: 'key',
      FUBON_CERT_PATH: 'cert.pfx',
      FUBON_ID: 'id',
      FUBON_OTHER: 'other',
    };
    expect(getBridgeEnv(keys, { root: '/app', token: 'token' })).toEqual({
      FUBON_API_KEY: 'key',
      FUBON_BRIDGE_TOKEN: 'token',
      FUBON_CERT_PASSWORD: '',
      FUBON_CERT_PATH: '/app/cert.pfx',
      FUBON_ID: 'id',
    });
  });
});

describe('fubonBridge', () => {
  it('should give the token to the server and not to the browser', async () => {
    writeFileSync(join(folder, 'token.js'), 'export const token = __FUBON_BRIDGE_TOKEN__;');
    const server = await createServer({
      configFile: false,
      environments: { void_worker: {} },
      logLevel: 'silent',
      plugins: [fubonBridge('secret')],
      root: folder,
      server: { hmr: false, middlewareMode: true, watch: null, ws: false },
    });
    try {
      const read = async (name: string) =>
        (await server.environments[name].transformRequest('/token.js'))?.code;
      expect(await read('void_worker')).toContain('secret');
      expect(await read('client')).toContain('__FUBON_BRIDGE_TOKEN__');
      expect(await read('client')).not.toContain('secret');
      const defines = await server.environments.client.transformRequest('/@vite/env');
      expect(defines?.code).not.toContain('secret');
    } finally {
      await server.close();
    }
  });
});

describe('unpackKit', () => {
  const pack = (content: string): string => {
    const zip = join(folder, 'kit.zip');
    writeFileSync(join(folder, ARCHIVE), content);
    execFileSync('zip', ['-jq', zip, join(folder, ARCHIVE)]);
    return zip;
  };

  it('should leave what is there alone when the kit is another one', () => {
    const target = join(folder, 'kit');
    mkdirSync(target);
    writeFileSync(join(target, ARCHIVE), 'old');
    expect(() => unpackKit(pack('tampered'), target)).toThrow('not the one');
    expect(readFileSync(join(target, ARCHIVE), 'utf8')).toBe('old');
    expect(() => unpackKit(pack('tampered'), join(folder, 'new'))).toThrow('not the one');
    expect(existsSync(join(folder, 'new'))).toBe(false);
  });

  it('should put the right one in place', () => {
    const target = join(folder, 'kit');
    unpackKit(pack('kit'), target, createHash('sha256').update('kit').digest('hex'));
    expect(readFileSync(join(target, ARCHIVE), 'utf8')).toBe('kit');
  });
});
