const cinemas = [
  { slug: 'cinema-demo-sao-mai', name: 'Rạp mẫu Sao Mai', city: 'Đà Nẵng', address: 'Khu điện ảnh mẫu Sao Mai' },
  { slug: 'cinema-demo-hai-au', name: 'Rạp mẫu Hải Âu', city: 'Cần Thơ', address: 'Khu điện ảnh mẫu Hải Âu' },
];

const roomDefinitions = [
  { name: 'Phòng mẫu 01', screen_type: 'standard', supports_3d: true, total_rows: 3, total_columns: 6 },
  { name: 'Phòng mẫu IMAX', screen_type: 'imax', supports_3d: true, total_rows: 3, total_columns: 6 },
];

const rows = [
  { label: 'A', type: 'standard', span: 1 },
  { label: 'B', type: 'vip', span: 1 },
  { label: 'C', type: 'couple', span: 2 },
];

const formatPrices = { '2D': 65000, '3D': 90000, IMAX: 120000 };
const seatSurcharges = { standard: 0, vip: 20000, couple: 55000 };
const daySurcharges = { weekday: 0, weekend: 15000, holiday: 25000 };

const combos = [
  { name: 'Combo mẫu Sao Mai', description: 'Một bắp rang và một nước ngọt', price: 65000 },
  { name: 'Combo mẫu Hải Âu', description: 'Một bắp rang lớn và hai nước ngọt', price: 99000 },
];

export async function seed(knex) {
  await knex.transaction(async (trx) => {
    await trx('cinemas').insert(cinemas).onConflict('slug').ignore();
    const seededCinemas = await trx('cinemas')
      .whereIn('slug', cinemas.map(({ slug }) => slug))
      .select('slug', 'id');
    const cinemaIds = new Map(seededCinemas.map(({ slug, id }) => [slug, id]));

    const rooms = roomDefinitions.map((room, index) => ({
      ...room,
      cinema_id: cinemaIds.get(cinemas[index].slug),
    }));
    await trx('rooms').insert(rooms).onConflict(['cinema_id', 'name']).ignore();

    for (const { cinema_id, name } of rooms) {
      const room = await trx('rooms').where({ cinema_id, name }).first('id', 'total_rows', 'total_columns');
      if (room.total_rows < 3 || room.total_columns < 6) {
        throw new Error(`Demo room "${name}" is too small for its seed layout.`);
      }

      const seats = rows.flatMap(({ label, type, span }) =>
        Array.from({ length: 6 / span }, (_, index) => ({
          room_id: room.id,
          row_label: label,
          column_number: 1 + index * span,
          seat_type: type,
          span,
        })),
      );
      await trx('seats').insert(seats)
        .onConflict(['room_id', 'row_label', 'column_number']).ignore();
    }

    const globalPrices = Object.entries(formatPrices).flatMap(([format, base]) =>
      Object.entries(seatSurcharges).flatMap(([seat_type, seatSurcharge]) =>
        Object.entries(daySurcharges).map(([day_type, daySurcharge]) => ({
          cinema_id: null, format, seat_type, day_type, price: base + seatSurcharge + daySurcharge,
        })),
      ),
    );
    const localPrice = {
      cinema_id: cinemaIds.get(cinemas[0].slug), format: '2D', seat_type: 'standard', day_type: 'weekday', price: 60000,
    };
    await trx('ticket_prices').insert([...globalPrices, localPrice])
      .onConflict(['cinema_id', 'format', 'seat_type', 'day_type']).ignore();

    // Combo names have no unique constraint, so serialize the existence checks and inserts.
    await trx.raw('LOCK TABLE combos IN SHARE ROW EXCLUSIVE MODE');
    for (const combo of combos) {
      const existing = await trx('combos').where({ name: combo.name }).first('id');
      if (!existing) await trx('combos').insert(combo);
    }
  });
}
