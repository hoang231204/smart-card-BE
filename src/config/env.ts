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
  },
  jwt: {
    secret: process.env.JWT_SECRET ?? 'smart-card-dev-jwt-secret-change-in-production',
    expiresIn: process.env.JWT_EXPIRES_IN ?? '1d',
  },
} as const;
