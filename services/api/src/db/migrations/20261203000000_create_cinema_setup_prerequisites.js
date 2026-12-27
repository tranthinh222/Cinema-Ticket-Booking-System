const enums = {
  screen_type: ['standard', 'imax'],
  seat_type: ['standard', 'vip', 'couple'],
  movie_format: ['2D', '3D', 'IMAX'],
  day_type: ['weekday', 'weekend', 'holiday'],
};

export async function up(knex) {
  await knex.raw('CREATE EXTENSION IF NOT EXISTS btree_gist');

  for (const [name, labels] of Object.entries(enums)) {
    const { rows: [existing] } = await knex.raw(`
      SELECT t.typtype AS kind,
             ARRAY(SELECT e.enumlabel::text FROM pg_enum AS e
                   WHERE e.enumtypid = t.oid ORDER BY e.enumsortorder) AS labels
      FROM pg_type AS t
      WHERE t.oid = to_regtype(?)
    `, [name]);

    if (!existing) {
      // Labels are fixed schema constants. PostgreSQL's CREATE TYPE needs SQL string literals.
      const literals = labels.map((label) => `'${label.replaceAll("'", "''")}'`).join(', ');
      await knex.raw(`CREATE TYPE ?? AS ENUM (${literals})`, [name]);
    } else if (existing.kind !== 'e' || existing.labels.join(',') !== labels.join(',')) {
      throw new Error(`Shared PostgreSQL type ${name} must be an enum with labels: ${labels.join(', ')}.`);
    }
  }
}

export async function down() {
  // Shared types and operator classes can belong to or be used by other modules.
  // Keep them on rollback; up reuses compatible objects when Knex reapplies this migration.
}
