import { db, ilike, or, sql } from 'void/db';
import { instrument } from '../../db/schema.ts';
import { QuoteGateway } from '../../durable-objects/quote-gateway.ts';
import type { Instrument, SymbolMatch } from '../market/types.ts';
import { createYahooClient, fetchUsInstruments, searchYahoo } from '../market/yahoo.ts';
import { readInstruments, saveInstruments } from './catalog.ts';

const ASCII_ONLY = /^[\x20-\x7e]+$/;

const findMissing = (ids: string[], found: Instrument[]): string[] => {
  const known = new Set(found.map(({ id }) => id));
  return ids.filter((id) => !known.has(id));
};

/** The instruments behind `ids`. A US symbol met for the first time is looked up and kept. */
export const findInstruments = async (ids: string[]): Promise<Instrument[]> => {
  const found = await readInstruments(ids);
  if (found.length === ids.length) {
    return found;
  }

  await QuoteGateway.get('main').ensureCatalog();
  found.push(...(await readInstruments(findMissing(ids, found))));

  // A Taiwan code starts with a digit, and the catalog holds all of them.
  const unknown = findMissing(ids, found).filter((id) => ASCII_ONLY.test(id) && !/^\d/.test(id));
  if (unknown.length > 0) {
    const added = await fetchUsInstruments(createYahooClient(), unknown);
    if (added.length > 0) {
      await saveInstruments(added);
      found.push(...added);
    }
  }
  return found;
};

const searchCatalog = (query: string, limit: number): Promise<SymbolMatch[]> => {
  const pattern = query.replace(/[%\\_]/g, String.raw`\$&`);
  const { currency, exchange, id, market, name, type } = instrument;
  return db
    .select({ exchange, id, name, type })
    .from(instrument)
    .where(or(ilike(id, `%${pattern}%`), ilike(name, `%${pattern}%`)))
    .orderBy(
      sql`case when ${id} ilike ${pattern} then 0 when ${id} ilike ${`${pattern}%`} then 1 when ${name} ilike ${`${pattern}%`} then 2 else 3 end`,
      sql`${market} = 'crypto' and ${currency} <> 'USDT'`,
      sql`length(${id})`,
      id,
    )
    .limit(limit);
};

/** Yahoo refuses anything but Latin letters, and a failure there must not hide what the catalog has. */
const searchUs = async (query: string, limit: number): Promise<SymbolMatch[]> => {
  if (!ASCII_ONLY.test(query)) {
    return [];
  }
  try {
    return await searchYahoo(createYahooClient(), query, limit);
  } catch (error) {
    console.warn('Yahoo search failed:', error);
    return [];
  }
};

export const searchInstruments = async (query: string, limit: number): Promise<SymbolMatch[]> => {
  await QuoteGateway.get('main').ensureCatalog();
  const [stored, us] = await Promise.all([searchCatalog(query, limit), searchUs(query, limit)]);

  const known = new Set(stored.map(({ id }) => id));
  const isExact = ({ id }: SymbolMatch): boolean => id === query.toUpperCase();
  return [...stored, ...us.filter(({ id }) => !known.has(id))]
    .toSorted((a, b) => Number(isExact(b)) - Number(isExact(a)))
    .slice(0, limit);
};
