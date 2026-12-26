import { createFateServer, FateRequestError, type SourceInput } from '@nkzw/fate/server';
import { createDrizzleSourceAdapter } from '@nkzw/fate/server/drizzle';
import { createVoidFateLive } from 'void-fate/server';
import { db, eq } from 'void/db';
import { z } from 'zod';
import schema, { watchlist } from '../../db/schema.ts';
import { dropUnlisted } from '../server/listed.ts';
import { Root, watchlistDataView } from './views.ts';

interface AppContext {
  request: Request;
}

interface ResolverOptions<Input> {
  ctx: AppContext;
  input: Input;
  select: string[];
  selectionArgs?: SourceInput['selectionArgs'];
}

const watchlistInput = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  position: z.number().int().min(0),
  symbols: z.array(z.string().min(1)),
});

const source = createDrizzleSourceAdapter<AppContext>({ db, schema, views: Root });

export const fateLive = createVoidFateLive();
export const { live } = fateLive;

export const fateServer = createFateServer({
  context: ({ request }): AppContext => ({ request }),
  live: { authorize: () => true, bus: live },
  mutations: {
    'watchlist.remove': {
      input: z.object({ id: z.string().min(1) }),
      resolve: async ({ input }: ResolverOptions<{ id: string }>) => {
        await db.delete(watchlist).where(eq(watchlist.id, input.id));
        await dropUnlisted();
        return { id: input.id };
      },
      type: 'Watchlist',
    },
    'watchlist.save': {
      input: watchlistInput,
      resolve: async ({
        ctx,
        input,
        select,
        selectionArgs,
      }: ResolverOptions<z.infer<typeof watchlistInput>>) => {
        const { id, ...values } = input;
        await db
          .insert(watchlist)
          .values(input)
          .onConflictDoUpdate({ set: values, target: watchlist.id });
        await dropUnlisted();
        const saved = await source.resolveById({
          ctx,
          id,
          input: { select, selectionArgs },
          view: watchlistDataView,
        });
        if (!saved) {
          throw new FateRequestError('NOT_FOUND', 'Watchlist not found.');
        }
        return saved;
      },
      type: 'Watchlist',
    },
  },
  roots: Root,
  sources: source,
});

export * from './views.ts';
