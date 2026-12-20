import { Router } from 'express';
import helmet from 'helmet';
import { z } from 'zod';
import { authenticate } from '../middlewares/authenticate.js';
import { authorize } from '../middlewares/authorize.js';
import { scopeToCinema } from '../middlewares/scopeToCinema.js';
import { validate } from '../middlewares/validate.js';
import { createSalesReportStore } from './store.js';

const date = z.iso.date();
const id = z.coerce.number().int().positive().max(2_147_483_647);
const query = z.object({ from: date, to: date, movie_id: id.optional(), cinema_id: id.optional() }).strict()
  .refine(({ from, to }) => from <= to, { message: 'Ngày bắt đầu phải trước ngày kết thúc.' });

export function createReportsRouter(database, { salesReport = createSalesReportStore(database) } = {}) {
  const router = Router();
  router.use(helmet({ contentSecurityPolicy: false }));
  router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  router.get('/reports/sales', authenticate, authorize('admin', 'manager'), validate({ query }),
    scopeToCinema(), async (req, res) => {
      const { from, to, movie_id: movieId, cinema_id: requestedCinemaId } = res.locals.validated.query;
      const assigned = res.locals.cinemaScope.cinemaId;
      if (assigned && requestedCinemaId && requestedCinemaId !== assigned) {
        return res.status(404).json({ error: 'Không tìm thấy rạp chiếu.' });
      }
      res.json(await salesReport({ from, to, movieId, cinemaId: assigned ?? requestedCinemaId }));
    });
  return router;
}
