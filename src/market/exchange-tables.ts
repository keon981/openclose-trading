import { z } from 'zod';

const tableSchema = z.object({
  data: z.array(z.array(z.union([z.string(), z.number()]))).optional(),
  fields: z.array(z.string()).optional(),
});

/** An answer of the TWSE or TPEx website: one table, or several under `tables`. */
const answerSchema = tableSchema.extend({
  date: z.string().optional(),
  stat: z.string(),
  tables: z.array(tableSchema.partial()).optional(),
});

/** Where each column sits and the title it must have there, as some titles come up more than once. */
export type Columns<Name extends string> = Record<Name, [index: number, title: string]>;

const REQUEST_TIMEOUT = 40_000;
const NOTHING_FOUND = ['沒有符合條件的資料', 'Data Not Found'];

/** Reads `1,234.50`; `--` and other placeholders are null. */
export const parseNumber = (text: number | string): number | null => {
  const plain = String(text).replaceAll(',', '').trim();
  const value = Number(plain);
  return plain === '' || Number.isNaN(value) ? null : value;
};

/** `2026-12-24` out of `115年12月24日`, `115/12/24`, `1151224` or `2026/12/24`. */
export const parseDate = (text: string): string => {
  const [, year, month, day] = /^(\d{2,4})\D?(\d{2})\D?(\d{2})\D?$/.exec(text.trim()) ?? [];
  if (!day) {
    throw new Error(`${text} is not a date`);
  }
  return `${year.length === 4 ? year : Number(year) + 1911}-${month}-${day}`;
};

/**
 * The rows of the table with these columns, by name. Empty when the exchange has nothing for the
 * request; a table without those columns means the exchange changed its format, and throws.
 */
export const readRows = <Name extends string>(
  answer: unknown,
  columns: Columns<Name>,
  day?: string,
): Record<Name, string>[] => {
  const { date, stat, tables, ...first } = answerSchema.parse(answer);
  if (stat.toUpperCase() !== 'OK') {
    if (NOTHING_FOUND.some((text) => stat.includes(text))) {
      return [];
    }
    throw new Error(`The exchange answered: ${stat}`);
  }
  if (day && date !== day.replaceAll('-', '')) {
    throw new Error(`Asked for ${day}, got ${date}`);
  }

  const filled = (tables ?? [first]).filter(({ data }) => data && data.length > 0);
  if (filled.length === 0) {
    return [];
  }
  const entries = Object.entries(columns) as [Name, [number, string]][];
  const table = filled.find(({ fields }) =>
    entries.every(([, [index, title]]) => fields?.[index]?.trim() === title),
  );
  if (!table?.data) {
    throw new Error(`No table has the columns ${entries.map(([, [, title]]) => title).join(', ')}`);
  }
  return table.data.map(
    (row) =>
      Object.fromEntries(
        entries.map(([name, [index]]) => [name, String(row[index]).trim()]),
      ) as Record<Name, string>,
  );
};

export const fetchAnswer = async (url: string): Promise<unknown> => {
  const response = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT) });
  if (!response.ok) {
    throw new Error(`${new URL(url).hostname} answered ${response.status}`);
  }
  return response.json();
};
