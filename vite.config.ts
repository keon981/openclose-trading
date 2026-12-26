import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { voidReact } from '@void/react/plugin';
import { fate } from 'react-fate/vite';
import { defineConfig, lazyPlugins } from 'vite-plus';
import { voidPlugin } from 'void';
import { fubonBridge } from './fubon/vite-plugin.ts';

const isTest = process.env.NODE_ENV === 'test' || process.env.VITEST;

const GENERATED_FILES = [
  '**/.cloudflare/**',
  '.fate/**',
  '.fubon/**',
  '.void/**',
  '.void-wrangler.jsonc',
  'db/migrations/**',
  'dist/**',
  'node_modules/**',
];

export default defineConfig({
  environments: {
    void_worker: {
      optimizeDeps: {
        exclude: [
          '@nkzw/fate/client',
          '@nkzw/fate/server',
          'react-fate/client',
          'void-fate/react',
          'void-fate/server',
        ],
      },
    },
  },
  fmt: {
    ignorePatterns: [...GENERATED_FILES, '.agents/**', 'docs/**', 'pnpm-lock.yaml'],
    singleQuote: true,
  },
  lint: {
    ignorePatterns: [...GENERATED_FILES, '.agents/**'],
    options: { typeAware: true, typeCheck: true },
    plugins: ['react', 'typescript', 'unicorn', 'oxc'],
  },
  optimizeDeps: {
    exclude: ['@nkzw/fate/client', 'react-fate/client', 'void-fate/react'],
  },
  plugins: [
    ...(lazyPlugins(() => [
      tailwindcss(),
      ...(isTest
        ? [react({ compiler: true })]
        : [fubonBridge(), voidPlugin(), voidReact({ react: { compiler: true } })]),
    ]) ?? []),
    fate({ module: './src/fate/server.ts', transport: 'void' }),
  ],
  server: { port: 6001 },
  ssr: { noExternal: ['void-fate'] },
});
