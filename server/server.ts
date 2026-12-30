import { createApp, lakebase, server } from '@databricks/appkit';
import { databricksAi } from './kb/ai';
import { registerRoutes } from './kb/routes';
import { prepareDatabase } from './kb/schema';
import { createStore } from './kb/store';
import type { Db } from './kb/types';

createApp({
  plugins: [lakebase(), server()],
  onPluginsReady(appkit) {
    const { pool } = appkit.lakebase;
    const db: Db = {
      query: (text, params) => pool.query(text, params),
      async transaction(work) {
        const client = await pool.connect();
        let broken = false;
        try {
          await client.query('BEGIN');
          const result = await work((text, params) => client.query(text, params));
          await client.query('COMMIT');
          return result;
        } catch (err) {
          await client.query('ROLLBACK').catch(() => {
            broken = true;
          });
          throw err;
        } finally {
          // A connection that cannot roll back is closed, so it is never used again.
          client.release(broken);
        }
      },
    };

    // Prepared once. After a failure (for example, the database was asleep) the next request tries again.
    let prepared: Promise<void> | undefined;
    const ready = () => {
      prepared ??= prepareDatabase(db, Boolean(process.env.DATABRICKS_CLIENT_ID)).catch((err: unknown) => {
        prepared = undefined;
        throw err;
      });
      return prepared;
    };
    ready().catch((err: unknown) => console.error('[kb] Database setup failed:', err));

    registerRoutes(appkit.server, { store: createStore(db, databricksAi), ai: databricksAi, ready });
  },
}).catch(console.error);
