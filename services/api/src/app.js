import express from 'express';
import cors from 'cors';
import routes from './routes/index.js';
import { errorHandler } from './middlewares/errorHandler.js';
import { createDocumentationRouter } from './openapi/router.js';

const app = express();

app.use(cors());
app.use(express.json());
app.get('/', (req, res) => {
  res.json({ message: 'Cinema API is running' });
});
app.use('/api', routes);
app.use(createDocumentationRouter());
app.use(errorHandler);

export default app;
