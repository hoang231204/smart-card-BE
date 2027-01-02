import dotenv from 'dotenv';

dotenv.config();

export const env = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: Number(process.env.PORT ?? 3000),
  db: {
    host: process.env.MYSQL_HOST ?? process.env.DB_HOST ?? '127.0.0.1',
    port: Number(process.env.MYSQL_PORT ?? process.env.DB_PORT ?? 3306),
    name: process.env.MYSQL_DATABASE ?? process.env.DB_NAME ?? 'smart_student_card',
    user: process.env.MYSQL_USER ?? process.env.DB_USER ?? 'root',
    pass: process.env.MYSQL_PASSWORD ?? process.env.DB_PASS ?? '',
    dialect: (process.env.DB_DIALECT ?? 'mysql') as 'mysql',
    ssl: process.env.MYSQL_SSL === 'true',
  },
  profileAesKey: process.env.PROFILE_AES_KEY ?? '',
  simulator: {
    baseUrl: (process.env.SIMULATOR_BASE_URL ?? 'http://localhost:8080').replace(/\/+$/, ''),
    serviceToken: process.env.SIMULATOR_SERVICE_TOKEN ?? '',
    jwtSecret:
      process.env.SIMULATOR_JWT_SECRET ?? 'dev-simulator-internal-jwt-secret-32bytes',
  },
  jwt: {
    secret: process.env.JWT_SECRET ?? 'smart-card-dev-jwt-secret-change-in-production',
    expiresIn: process.env.JWT_EXPIRES_IN ?? '1d',
  },
  vnpay: {
    tmnCode: (process.env.VNP_TMN_CODE ?? '').trim(),
    hashSecret: (process.env.VNP_HASH_SECRET ?? '').trim(),
    url: (process.env.VNP_URL ?? 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html').trim(),
    returnUrl: (
      process.env.VNP_RETURN_URL ?? 'http://localhost:3000/api/v1/payments/vnpay/return'
    ).trim(),
    apiUrl: (
      process.env.VNP_API_URL ?? 'https://sandbox.vnpayment.vn/merchant_webapi/api/transaction'
    ).trim(),
    minAmount: Number(process.env.VNP_MIN_AMOUNT ?? 10000),
    maxAmount: Number(process.env.VNP_MAX_AMOUNT ?? 50000000),
    expireMinutes: Number(process.env.VNP_EXPIRE_MINUTES ?? 15),
    ipnWhitelist: (process.env.VNP_IPN_WHITELIST ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  },
  vietqr: {
    bankId: (process.env.VIETQR_BANK_ID ?? '').trim().toUpperCase(),
    accountNo: (process.env.VIETQR_ACCOUNT_NO ?? '').trim(),
    accountName: (process.env.VIETQR_ACCOUNT_NAME ?? '').trim(),
    template: (process.env.VIETQR_TEMPLATE ?? 'compact2').trim(),
    sepayApiKey: (process.env.SEPAY_WEBHOOK_API_KEY ?? '').trim(),
    minAmount: Number(process.env.VIETQR_MIN_AMOUNT ?? 2000),
    maxAmount: Number(process.env.VIETQR_MAX_AMOUNT ?? 50000000),
    expireMinutes: Number(process.env.VIETQR_EXPIRE_MINUTES ?? 15),
  },
  smtp: {
    service: (process.env.SMTP_SERVICE ?? '').trim(),
    host: (process.env.SMTP_HOST ?? 'smtp.gmail.com').trim(),
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: process.env.SMTP_SECURE === 'true',
    user: (process.env.SMTP_USER ?? process.env.SMTP_MAIL ?? '').trim(),
    pass: (process.env.SMTP_PASS ?? '').trim(),
    from: (process.env.SMTP_FROM ?? process.env.SMTP_USER ?? process.env.SMTP_MAIL ?? '').trim(),
    webhookUrl: (process.env.MAIL_WEBHOOK_URL ?? '').trim(),
    webhookSecret: (process.env.MAIL_WEBHOOK_SECRET ?? '').trim(),
  },
} as const;
