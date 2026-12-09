import { Request, Response } from 'express';
import { sequelize } from '../../../../config/database';
import { simulatorClient } from '../../services/simulator.client';

export async function getHealth(_req: Request, res: Response): Promise<void> {
  let dbStatus = 'disconnected';
  try {
    await sequelize.authenticate();
    dbStatus = 'connected';
  } catch {
    dbStatus = 'disconnected';
  }

  let simulatorStatus = 'disconnected';
  try {
    const sim = await simulatorClient.checkHealth();
    simulatorStatus = sim?.status === 'UP' ? 'connected' : 'disconnected';
  } catch {
    simulatorStatus = 'disconnected';
  }

  res.status(200).json({
    success: true,
    status: 'ok',
    database: dbStatus,
    simulator: simulatorStatus,
    timestamp: new Date().toISOString(),
  });
}
