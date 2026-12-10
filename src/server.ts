import app from './app';
import { connectDatabase } from './config/database';
import { env } from './config/env';
import './api/v1/models';
import { reconcilePendingDeposits } from './api/v1/services/vnpayDeposit.service';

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

  // Periodic Flow D reconciliation for stale PENDING VNPay deposits (every 5 minutes)
  const RECONCILE_INTERVAL_MS = 5 * 60 * 1000;
  setInterval(() => {
    reconcilePendingDeposits().catch((err) => {
      console.warn('[VNPay Reconcile] skipped:', err instanceof Error ? err.message : err);
    });
  }, RECONCILE_INTERVAL_MS).unref();
}

bootstrap();
