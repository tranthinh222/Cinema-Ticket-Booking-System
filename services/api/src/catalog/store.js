import { createPaginationMetadata } from '../middlewares/paginate.js';

function error(status, message) {
  return Object.assign(new Error(message), { status });
}

export function catalogError(cause) {
  if (cause.code === '23505') return error(409, 'A price already exists for this scope, format, seat and day');
  if (cause.code === '23503') return error(409, 'Resource reference conflict');
  return cause;
}

export function createCatalogStore(db, catalog) {
  const columns = Object.keys(catalog.output.shape);
  const table = () => db(catalog.table);
  function required(row) {
    if (!row) throw error(404, 'Resource not found');
    return row;
  }
  return {
    async list({ query }, pagination) {
      const rows = table();
      for (const [key, value] of Object.entries(query)) {
        if (key === 'cinema_id' && value === 'global') rows.whereNull(key);
        else rows.where(key, key === 'is_active' ? value === 'true' : value);
      }
      const [{ count }] = await rows.clone().count('* as count');
      const data = await rows.select(columns).orderBy('id').limit(pagination.limit).offset(pagination.offset);
      return { data, pagination: createPaginationMetadata(pagination, Number(count)) };
    },
    async get({ params }) {
      return required(await table().where(params).first(columns));
    },
    async create({ body }) {
      const [row] = await table().insert(body).returning(columns);
      return row;
    },
    async update({ params, body }) {
      const [row] = await table().where(params).update({ ...body, updated_at: db.fn.now() }).returning(columns);
      return required(row);
    },
    async remove({ params }) {
      required(await table().where(params).del());
    },
  };
}
