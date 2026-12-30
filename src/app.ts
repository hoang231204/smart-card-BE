import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import morgan from 'morgan';
import { env } from './config/env';
import { errorHandler, notFoundHandler } from './api/v1/middlewares/errorHandler';
import { gzipJsonMiddleware } from './api/v1/middlewares/gzipJson.middleware';
import v1Routes from './api/v1/routes';

const app = express();

app.use(helmet());
app.use(cors());
app.use(gzipJsonMiddleware);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
if (env.nodeEnv !== 'test') {
  app.use(morgan('dev'));
}

app.use('/api/v1', v1Routes);

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
