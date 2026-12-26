import { defineEnv, string } from 'void/env';

/** The keys of the market data sources. Each may be left empty: what it unlocks is then left out. */
export default defineEnv({
  DATABASE_URL: string(),
  FINMIND_TOKEN: string().optional(),
  FUBON_API_KEY: string().optional(),
  FUBON_CERT_PASSWORD: string().optional(),
  FUBON_CERT_PATH: string().optional(),
  FUBON_ID: string().optional(),
  FUGLE_API_KEY: string().optional(),
});
