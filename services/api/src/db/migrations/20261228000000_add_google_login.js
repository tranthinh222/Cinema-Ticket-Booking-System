export async function up(knex) {
  await knex.schema.alterTable('users', (table) => {
    table.string('google_sub').unique();
  });
  await knex.raw(`
    ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;
    ALTER TABLE users ADD CONSTRAINT users_password_or_google
      CHECK (password_hash IS NOT NULL OR google_sub IS NOT NULL);
  `);
}

export async function down(knex) {
  // This requires Google-only accounts to have obtained a password first.
  await knex.raw('ALTER TABLE users ALTER COLUMN password_hash SET NOT NULL');
  await knex.raw('ALTER TABLE users DROP CONSTRAINT users_password_or_google');
  await knex.schema.alterTable('users', (table) => {
    table.dropColumn('google_sub');
  });
}
