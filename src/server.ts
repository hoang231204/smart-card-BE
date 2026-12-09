import app from './app';
import { connectDatabase } from './config/database';
import { env } from './config/env';
import './api/v1/models';

async function bootstrap(): Promise<void> {
  try {
    await connectDatabase();
  } catch (error) {
    console.warn(
      'Warning: Could not connect to database on startup. Check .env settings.',
      error instanceof Error ? error.message : error
    );
  }

  app.listen(env.port, () => {
    console.log(`Server running in ${env.nodeEnv} mode on http://localhost:${env.port}`);
  });
}

bootstrap();
