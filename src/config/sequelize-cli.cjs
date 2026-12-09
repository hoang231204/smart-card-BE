require('dotenv').config();

const baseConfig = {
  username: process.env.MYSQL_USER || process.env.DB_USER || 'root',
  password: process.env.MYSQL_PASSWORD || process.env.DB_PASS || null,
  database: process.env.MYSQL_DATABASE || process.env.DB_NAME || 'smart_card',
  host: process.env.MYSQL_HOST || process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.MYSQL_PORT || process.env.DB_PORT || 3306),
  dialect: process.env.DB_DIALECT || 'mysql',
  ...(process.env.MYSQL_SSL === 'true'
    ? {
        dialectOptions: {
          ssl: {
            require: true,
            rejectUnauthorized: false,
          },
        },
      }
    : {}),
};

module.exports = {
  development: baseConfig,
  test: {
    ...baseConfig,
    database: process.env.DB_NAME_TEST || `${baseConfig.database}_test`,
  },
  production: {
    ...baseConfig,
    logging: false,
  },
};
