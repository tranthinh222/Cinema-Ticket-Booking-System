import { Router } from 'express';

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
    res.json({ status: 'ok' });
  });

  return router;
}
