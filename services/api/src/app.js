import express from 'express';
import cors from 'cors';
import routes from './routes/index.js';
import db from './db/knex.js';
import { createCatalogModule } from './catalog/router.js';
import { cinemaReads, cinemaWrites, createCinemaRouter, registerCinemaOperations } from './cinema/router.js';
import { errorHandler } from './middlewares/errorHandler.js';
import { createMovieCatalogRouter } from './movie-catalog/router.js';
import { createDocumentationRouter } from './openapi/router.js';

export function createApp({ database = db, cinemaWriteAccess, catalogWriteAccess, movieWriteAccess } = {}) {
  const app = express();
  const catalog = createCatalogModule(database, catalogWriteAccess);
  const documentation = [registerCinemaOperations(cinemaReads), ...catalog.documentation];
  if (cinemaWriteAccess !== undefined) {
    documentation.push(registerCinemaOperations(cinemaWrites, { protectedWrites: true }));
  }

  app.use(cors());
  app.use(express.json());
  app.get('/', (req, res) => {
    res.json({ message: 'Cinema API is running' });
  });
  app.use('/api', routes, createCinemaRouter(database, cinemaWriteAccess));
  app.use('/api', catalog.router);
  app.use('/api', createMovieCatalogRouter({ database, writeAccess: movieWriteAccess }));
  app.use(createDocumentationRouter(documentation));
  app.use(errorHandler);
  return app;
}

export default createApp();
