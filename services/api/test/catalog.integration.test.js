import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import knex from 'knex';
import { createApp } from '../src/app.js';
import { catalogs } from '../src/catalog/schemas.js';
import { createCatalogStore, catalogError } from '../src/catalog/store.js';
import * as prerequisites from '../src/db/migrations/20261203000000_create_cinema_setup_prerequisites.js';
import * as base from '../src/db/migrations/20261203000100_create_cinemas_and_combos.js';
import * as rooms from '../src/db/migrations/20261203000200_create_rooms_ticket_prices_and_seats.js';
import { seed } from '../src/db/seeds/20261203000100_cinema_setup.js';

const connection = process.env.CINEMA_CATALOG_TEST_DATABASE_URL;

test('catalog on local PostgreSQL', { skip: !connection && 'Set CINEMA_CATALOG_TEST_DATABASE_URL' }, async t => {
  const url = new URL(connection);
  assert.ok(['postgres:', 'postgresql:'].includes(url.protocol));
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname));
  assert.match(url.pathname, /^\/cinema_(?:catalog|api)_test(?:_[a-z0-9_]+)?$/);
  assert.equal(url.search, '');

  const db = knex({ client: 'pg', connection });
  const trx = await db.transaction().catch(async err => { await db.destroy(); throw err; });
  t.after(async () => { try { await trx.rollback(); } finally { await db.destroy(); } });
  const schema = 'catalog_' + randomUUID().replaceAll('-', '');
  await trx.raw('CREATE SCHEMA ??', [schema]);
  await trx.raw('SET LOCAL search_path TO ??', [schema]);
  await prerequisites.up(trx);
  const { rows: [ext] } = await trx.raw("SELECT extnamespace::regnamespace::text AS ns FROM pg_extension WHERE extname = 'btree_gist'");
  await trx.raw('SET LOCAL search_path TO ??, ??', [schema, ext.ns]);
  await base.up(trx);
  await rooms.up(trx);
  await seed(trx);

  const server = createApp({ database: trx }).listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, 'listening');
  async function get(path, status = 200) {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api' + path);
    const body = await response.json();
    assert.equal(response.status, status, JSON.stringify(body));
    return body;
  }
  const prices = createCatalogStore(trx, catalogs[0]);
  const combos = createCatalogStore(trx, catalogs[1]);
  const cinema = await trx('cinemas').where({ slug: 'cinema-demo-sao-mai' }).first();

  await t.test('public reads paginate and distinguish chain and cinema prices', async () => {
    const page = await get('/ticket-prices?cinema_id=global&page=2&limit=7');
    assert.deepEqual(page.pagination, { page: 2, limit: 7, offset: 7, total: 27, totalPages: 4 });
    assert.equal(page.data.length, 7);
    assert.ok(page.data.every(row => row.cinema_id === null));
    const dimensions = '&format=2D&seat_type=standard&day_type=weekday';
    const global = await get('/ticket-prices?cinema_id=global' + dimensions);
    const local = await get('/ticket-prices?cinema_id=' + cinema.id + dimensions);
    assert.equal(global.data[0].price, 65000);
    assert.equal(local.data[0].price, 60000);
    assert.deepEqual(await get('/ticket-prices/' + local.data[0].id), local.data[0]);
    await get('/combos/2147483647', 404);
  });

  await t.test('price CRUD, uniqueness and cinema references', async () => {
    const body = { cinema_id: cinema.id, format: 'IMAX', seat_type: 'vip', day_type: 'holiday', price: 123000 };
    const row = await prices.create({ body });
    const params = { id: row.id };
    assert.equal((await prices.update({ params, body: { price: 124000 } })).price, 124000);
    for (const scope of [cinema.id, null, 2147483647]) {
      await assert.rejects(trx.transaction(sp => createCatalogStore(sp, catalogs[0]).create({ body: { ...body, cinema_id: scope } })),
        cause => catalogError(cause).status === 409);
    }
    await prices.remove({ params });
    await assert.rejects(prices.get({ params }), { status: 404 });
  });

  await t.test('combo CRUD and inactive filtering', async () => {
    const row = await combos.create({ body: { name: 'Combo test', price: 0 } });
    assert.equal(row.is_active, true);
    assert.equal(row.image_url, null);
    const params = { id: row.id };
    await combos.update({ params, body: { is_active: false, description: 'Updated' } });
    const inactive = await get('/combos?is_active=false');
    assert.deepEqual(inactive.data.map(combo => combo.id), [row.id]);
    assert.equal((await get('/combos?is_active=true')).pagination.total, 2);
    assert.equal((await get('/combos/' + row.id)).description, 'Updated');
    await combos.remove({ params });
    await get('/combos/' + row.id, 404);
    await assert.rejects(combos.update({ params, body: { price: 1 } }), { status: 404 });
  });
});
