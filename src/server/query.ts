import { db, type SQL } from 'void/db';

/** The rows of a statement written by hand. Its columns must match `Row`: nothing checks them. */
export const queryRows = async <Row extends object>(statement: SQL): Promise<Row[]> => {
  const { rows } = await db.execute(statement);
  return rows as Row[];
};
