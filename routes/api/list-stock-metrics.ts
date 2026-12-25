import { defineHandler } from 'void';
import { fail, succeed, type Envelope } from '../../src/rpc/envelope.ts';
import { loadScreenTable, type ScreenTable } from '../../src/server/screening.ts';

export const GET = defineHandler(async (): Promise<Envelope<ScreenTable>> => {
  try {
    return succeed(await loadScreenTable());
  } catch (error) {
    console.error('Stock metrics failed:', error);
    return fail('選股資料讀取失敗');
  }
});
