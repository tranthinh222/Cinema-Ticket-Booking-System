export async function up(knex) {
  await knex.schema.alterTable('payment_transactions', (table) => {
    table.text('booking_code').unique();
  });
  await knex.schema.alterTable('webhook_deliveries', (table) => {
    table.text('core_outcome');
  });
  await knex.schema.createTable('sepay_webhook_events', (table) => {
    table.bigIncrements('id');
    table.bigInteger('sepay_transaction_id').notNullable().unique();
    table.integer('payment_transaction_id').references('id').inTable('payment_transactions');
    table.text('reference_code');
    table.text('status').notNullable();
    table.boolean('verdict');
    table.jsonb('payload').notNullable();
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
  });
  await knex.schema.createTable('sepay_api_transactions', (table) => {
    table.uuid('sepay_api_transaction_id').primary();
    table.integer('payment_transaction_id').references('id').inTable('payment_transactions');
    table.bigInteger('sepay_webhook_transaction_id').unique();
    table.text('reference_code');
    table.text('status').notNullable();
    table.boolean('verdict');
    table.jsonb('payload').notNullable();
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
  });
  await knex.schema.createTable('sepay_reconciliation_state', (table) => {
    table.text('key').primary();
    table.uuid('last_transaction_id');
    table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
  });
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('sepay_reconciliation_state');
  await knex.schema.dropTableIfExists('sepay_api_transactions');
  await knex.schema.dropTableIfExists('sepay_webhook_events');
  await knex.schema.alterTable('payment_transactions', (table) => {
    table.dropColumn('booking_code');
  });
  await knex.schema.alterTable('webhook_deliveries', (table) => {
    table.dropColumn('core_outcome');
  });
}
