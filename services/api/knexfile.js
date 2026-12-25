import 'dotenv/config';

const parsedTimeout = Number(process.env.DB_STATEMENT_TIMEOUT_MS);
const statementTimeoutMs = Number.isSafeInteger(parsedTimeout) && parsedTimeout > 0 ? parsedTimeout : 5_000;

function withStatementTimeout(pool) {
  return {
    ...pool,
    afterCreate(conn, done) {
      conn.query(`SET statement_timeout = ${statementTimeoutMs}`, (err) => done(err, conn));
    },
  };
}

const baseConfig = {
  client: 'pg',
  connection: {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT) || 5432,
    database: process.env.DB_NAME || 'cinema_api',
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD || '',
  },
  migrations: {
    directory: './src/db/migrations',
    tableName: 'knex_migrations',
  },
  seeds: {
    directory: './src/db/seeds',
  },
};

export default {
  development: { ...baseConfig, pool: { min: 0, max: 10 } },
  // CI runs the tests with NODE_ENV=test.
  test: { ...baseConfig, pool: { min: 0, max: 5 } },
  production: { ...baseConfig, pool: { min: 2, max: 20 } },
};
