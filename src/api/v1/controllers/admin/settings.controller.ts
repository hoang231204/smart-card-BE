import { Request, Response } from 'express';
import { AppError } from '../../middlewares/errorHandler';
import { SystemSetting } from '../../models';

export interface PaymentMethodSettings {
  smartCardWallet: boolean;
  vietqrSepay: boolean;
  cash: boolean;
}

const DEFAULT_PAYMENT_METHODS: PaymentMethodSettings = {
  smartCardWallet: true,
  vietqrSepay: true,
  cash: true,
};

export async function getPaymentMethodSettingsData(): Promise<PaymentMethodSettings> {
  const row = await SystemSetting.findByPk('payment_methods').catch(() => null);
  if (!row || !row.settingValue || typeof row.settingValue !== 'object') {
    return { ...DEFAULT_PAYMENT_METHODS };
  }
  const val = row.settingValue as Record<string, unknown>;
  return {
    smartCardWallet: val.smartCardWallet !== false,
    vietqrSepay: val.vietqrSepay !== false,
    cash: val.cash !== false,
  };
}

export async function handleGetPaymentMethodSettings(_req: Request, res: Response): Promise<void> {
  const data = await getPaymentMethodSettingsData();
  res.status(200).json({ success: true, data });
}

export async function handleUpdatePaymentMethodSettings(
  req: Request,
  res: Response
): Promise<void> {
  const body = (req.body ?? {}) as Partial<PaymentMethodSettings>;
  const current = await getPaymentMethodSettingsData();
  const next: PaymentMethodSettings = {
    smartCardWallet:
      body.smartCardWallet !== undefined ? Boolean(body.smartCardWallet) : current.smartCardWallet,
    vietqrSepay:
      body.vietqrSepay !== undefined ? Boolean(body.vietqrSepay) : current.vietqrSepay,
    cash: body.cash !== undefined ? Boolean(body.cash) : current.cash,
  };

  if (!next.smartCardWallet && !next.vietqrSepay && !next.cash) {
    throw new AppError(
      'Phải bật ít nhất một phương thức thanh toán.',
      400,
      'AT_LEAST_ONE_PAYMENT_METHOD_REQUIRED'
    );
  }

  const existing = await SystemSetting.findByPk('payment_methods');
  const updatedBy = req.user?.userId ?? null;
  if (existing) {
    await existing.update({
      settingValue: next as unknown as Record<string, unknown>,
      updatedBy,
    });
  } else {
    await SystemSetting.create({
      settingKey: 'payment_methods',
      settingValue: next as unknown as Record<string, unknown>,
      updatedBy,
    });
  }

  res.status(200).json({ success: true, data: next });
}
