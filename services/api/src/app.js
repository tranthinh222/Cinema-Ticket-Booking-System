import express from 'express';
import cors from 'cors';
import routes from './routes/index.js';
import { errorHandler } from './middlewares/errorHandler.js';
import db from './db/knex.js';
import { createMovieCatalogRouter } from './movie-catalog/router.js';

export function createApp({ database = db, movieWriteAccess } = {}) {
  const app = express();

  app.use(cors());
  app.use(express.json());
  app.get('/', (req, res) => {
    res.json({ message: 'Cinema API is running' });
  });
  app.use('/api', routes);
  app.use('/api', createMovieCatalogRouter({ database, writeAccess: movieWriteAccess }));
  app.use(errorHandler);
  return app;
}

export default createApp();
