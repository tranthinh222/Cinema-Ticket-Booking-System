import { Router } from 'express';

/**
 * Creates the health check router. When a database handle is injected,
 * verifies PostgreSQL connectivity with `SELECT 1`.
 */
export function createHealthRouter({ db } = {}) {
  const router = Router();

  router.get('/', async (req, res) => {
    if (db) {
      try {
        await db.raw('SELECT 1');
      } catch {
        return res.status(503).json({ status: 'error', database: 'unreachable' });
      }
    }
    res.json({ status: 'ok', service: 'payment' });
  });

  return router;
}
