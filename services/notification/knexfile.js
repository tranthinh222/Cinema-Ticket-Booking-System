import 'dotenv/config';

const baseConfig = {
  client: 'pg',
  connection: {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT) || 5432,
    database: process.env.DB_NAME || 'cinema_notification',
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD || '',
  },
  migrations: {
    directory: './src/db/migrations',
    tableName: 'knex_migrations',
  },
};

export default {
  development: { ...baseConfig, pool: { min: 0, max: 10 } },
  test: { ...baseConfig, pool: { min: 0, max: 5 } },
  production: { ...baseConfig, pool: { min: 2, max: 20 } },
};
