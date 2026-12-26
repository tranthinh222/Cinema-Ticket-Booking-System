// Extra demo combos so the combo step and the admin catalogue show a realistic menu.
// Combo names have no unique constraint, so the table is locked while existing names are checked.
const combos = [
  { name: 'Combo đôi', description: 'Hai bắp rang và hai nước ngọt cho cặp đôi', price: 119000 },
  { name: 'Combo gia đình', description: 'Hai bắp rang lớn và ba nước ngọt', price: 169000 },
  { name: 'Bắp rang lớn', description: 'Một bắp rang lớn vị caramel', price: 59000 },
  { name: 'Nước ngọt lớn', description: 'Một ly nước ngọt lớn', price: 35000 },
];

export async function seed(knex) {
  await knex.transaction(async (trx) => {
    await trx.raw('LOCK TABLE combos IN SHARE ROW EXCLUSIVE MODE');
    for (const combo of combos) {
      const existing = await trx('combos').where({ name: combo.name }).first('id');
      if (!existing) await trx('combos').insert(combo);
    }
  });
}
