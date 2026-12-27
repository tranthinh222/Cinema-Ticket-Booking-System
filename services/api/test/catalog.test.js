import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { createApp } from '../src/app.js';
import { catalogs, priceInput, comboInput, idParams } from '../src/catalog/schemas.js';

test('ticket prices accept integer VND, valid dimensions and nullable scope', () => {
  const row = { format: '2D', seat_type: 'standard', day_type: 'weekday', price: 0 };
  assert.ok(priceInput.safeParse({ ...row, cinema_id: null }).success);
  for (const fields of [{ price: -1 }, { price: 1.5 }, { price: 2147483648 }, { price: '50000' },
    { cinema_id: 0 }, { format: '4D' }, { seat_type: 'other' }, { day_type: 'today' }, { id: 1 }]) {
    assert.equal(priceInput.safeParse({ ...row, ...fields }).success, false);
  }
  assert.equal(idParams.safeParse({ id: '2147483648' }).success, false);
  for (const catalog of catalogs) assert.equal(catalog.patch.safeParse({}).success, false);
});

test('combo input trims names and validates flags, money and image URLs', () => {
  assert.deepEqual(comboInput.parse({ name: '  Combo  ', price: 0 }), { name: 'Combo', price: 0 });
  for (const fields of [{ name: '  ' }, { description: 'a\0b' }, { is_active: 'false' },
    { image_url: 'javascript:void(0)' }, { price: 2.5 }]) {
    assert.equal(comboInput.safeParse({ name: 'Combo', price: 100, ...fields }).success, false);
  }
  assert.ok(catalogs[1].patch.safeParse({ image_url: null, is_active: false }).success);
});

test('public catalog rejects writes and documents only mounted methods', async t => {
  assert.throws(() => createApp({ catalogWriteAccess: {} }), /authenticate and authorize/);
  const server = createApp().listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, 'listening');
  const url = 'http://127.0.0.1:' + server.address().port;
  const document = await (await fetch(url + '/openapi.json')).json();
  for (const { path } of catalogs) {
    const base = '/api' + path;
    assert.deepEqual(Object.keys(document.paths[base]), ['get']);
    assert.deepEqual(Object.keys(document.paths[base + '/{id}']), ['get']);
    for (const [method, target] of [['POST', base], ['PATCH', base + '/1'], ['DELETE', base + '/1']]) {
      assert.equal((await fetch(url + target, { method })).status, 404);
    }
  }
  for (const path of ['/ticket-prices?limit=101', '/ticket-prices?cinema_id=-1', '/ticket-prices/a', '/combos?is_active=yes']) {
    assert.equal((await fetch(url + '/api' + path)).status, 400);
  }
});

test('configured catalog writes are documented and reject requests before validation', async t => {
  const app = createApp({ catalogWriteAccess: {
    authenticate: (_req, res) => res.sendStatus(401),
    authorize: () => assert.fail('authorization must follow successful authentication'),
  } });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, 'listening');
  const url = 'http://127.0.0.1:' + server.address().port;
  const doc = await (await fetch(url + '/openapi.json')).json();
  for (const { path } of catalogs) {
    const collection = '/api' + path;
    assert.ok(doc.paths[collection].post.responses[201]);
    const item = doc.paths[collection + '/{id}'];
    assert.ok(item.patch.responses[403]);
    assert.ok(item.delete.responses[204]);
    assert.equal((await fetch(url + collection, { method: 'POST' })).status, 401);
  }
});
