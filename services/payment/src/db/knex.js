import knex from 'knex';
import knexConfig from '../../knexfile.js';

const environment = process.env.NODE_ENV || 'development';

export function createDb(config = knexConfig[environment]) {
  return knex(config);
}
