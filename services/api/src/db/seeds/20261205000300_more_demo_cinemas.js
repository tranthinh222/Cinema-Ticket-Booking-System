// Extra demo cinemas so the admin list, the customer filters and the reports look like a real chain.
// Names, addresses and phone numbers are made up. Prices come from the global ticket_prices rows.
//
// Idempotent: cinemas, rooms and seats are inserted with ON CONFLICT DO NOTHING, and a room only gets
// demo showtimes while it has none, so restarts never move existing screenings or their bookings.

const cinemas = [
  { slug: 'cinema-demo-ho-guom', name: 'Rạp mẫu Hồ Gươm', city: 'Hà Nội', address: '12 phố Tràng Tiền, quận Hoàn Kiếm', phone: '02400000101' },
  { slug: 'cinema-demo-tay-ho', name: 'Rạp mẫu Tây Hồ', city: 'Hà Nội', address: '45 đường Lạc Long Quân, quận Tây Hồ', phone: '02400000102' },
  { slug: 'cinema-demo-ben-thanh', name: 'Rạp mẫu Bến Thành', city: 'TP. Hồ Chí Minh', address: '88 đường Lê Lợi, quận 1', phone: '02800000201' },
  { slug: 'cinema-demo-thu-duc', name: 'Rạp mẫu Thủ Đức', city: 'TP. Hồ Chí Minh', address: '210 đường Võ Văn Ngân, TP. Thủ Đức', phone: '02800000202' },
  { slug: 'cinema-demo-song-han', name: 'Rạp mẫu Sông Hàn', city: 'Đà Nẵng', address: '30 đường Bạch Đằng, quận Hải Châu', phone: '02360000301' },
  { slug: 'cinema-demo-co-do', name: 'Rạp mẫu Cố Đô', city: 'Huế', address: '15 đường Lê Lợi, phường Vĩnh Ninh', phone: '02340000401' },
  { slug: 'cinema-demo-cua-cam', name: 'Rạp mẫu Cửa Cấm', city: 'Hải Phòng', address: '60 đường Điện Biên Phủ, quận Ngô Quyền', phone: '02250000501' },
  { slug: 'cinema-demo-ninh-kieu', name: 'Rạp mẫu Ninh Kiều', city: 'Cần Thơ', address: '22 đường Hai Bà Trưng, quận Ninh Kiều', phone: '02920000601' },
];

// Every cinema gets the same three rooms; the layouts stay within the 26 x 30 room limit.
const rooms = [
  { name: 'Phòng 01', screen_type: 'standard', supports_3d: false, total_rows: 8, total_columns: 12, vipRows: 2, coupleRows: 1, aisleAfter: 0 },
  { name: 'Phòng 02', screen_type: 'standard', supports_3d: true, total_rows: 10, total_columns: 14, vipRows: 3, coupleRows: 1, aisleAfter: 7 },
  { name: 'Phòng IMAX', screen_type: 'imax', supports_3d: true, total_rows: 12, total_columns: 18, vipRows: 4, coupleRows: 2, aisleAfter: 9 },
];

// Three screenings per room per day keeps a whole day under the customer page's 100-showtime request.
const slots = ['10:00', '14:00', '19:00'];
const scheduleDays = [1, 2, 3, 4, 5];
const turnaroundMinutes = 20;

function rowLabel(number) {
  let label = '';
  while (number > 0) {
    number -= 1;
    label = String.fromCharCode(65 + (number % 26)) + label;
    number = Math.floor(number / 26);
  }
  return label;
}

// Couple rows at the back, VIP rows centred in front of them, one empty aisle column.
function seatLayout(roomId, { total_rows, total_columns, vipRows, coupleRows, aisleAfter }) {
  const front = total_rows - coupleRows;
  const firstVip = Math.ceil((front - vipRows) / 2) + 1;
  const seats = [];
  for (let row = 1; row <= total_rows; row++) {
    const seat_type = row > front ? 'couple' : row >= firstVip && row < firstVip + vipRows ? 'vip' : 'standard';
    const span = seat_type === 'couple' ? 2 : 1;
    for (let column = 1; column + span - 1 <= total_columns; column++) {
      const crossesAisle = aisleAfter && column <= aisleAfter + 1 && column + span - 1 >= aisleAfter + 1;
      if (crossesAisle) continue;
      seats.push({ room_id: roomId, row_label: rowLabel(row), column_number: column, seat_type, span });
      column += span - 1;
    }
  }
  return seats;
}

export async function seed(knex) {
  await knex.transaction(async (trx) => {
    await trx('cinemas').insert(cinemas).onConflict('slug').ignore();
    const seeded = await trx('cinemas').whereIn('slug', cinemas.map(({ slug }) => slug)).orderBy('id').select('id');

    const roomRows = seeded.flatMap(({ id }) => rooms.map(({ name, screen_type, supports_3d, total_rows, total_columns }) => ({
      cinema_id: id, name, screen_type, supports_3d, total_rows, total_columns,
    })));
    await trx('rooms').insert(roomRows).onConflict(['cinema_id', 'name']).ignore();
    const savedRooms = await trx('rooms')
      .whereIn('cinema_id', seeded.map(({ id }) => id))
      .whereIn('name', rooms.map(({ name }) => name))
      .orderBy('id')
      .select('id', 'cinema_id', 'name', 'screen_type', 'supports_3d', 'total_rows', 'total_columns', 'is_active');

    for (const room of savedRooms) {
      const plan = rooms.find(({ name }) => name === room.name);
      // An admin may have resized a seeded room; only lay out seats while it still matches the plan.
      if (room.total_rows !== plan.total_rows || room.total_columns !== plan.total_columns) continue;
      await trx('seats').insert(seatLayout(room.id, plan))
        .onConflict(['room_id', 'row_label', 'column_number']).ignore();
    }

    await trx.raw('LOCK TABLE showtimes IN SHARE ROW EXCLUSIVE MODE');
    const movies = await trx('movies').where({ status: 'now_showing' }).whereNull('deleted_at')
      .where('duration_minutes', '<=', 190).orderBy('id').select('id', 'duration_minutes');
    if (!movies.length) return;

    const scheduled = new Set((await trx('showtimes').whereIn('room_id', savedRooms.map(({ id }) => id))
      .distinct('room_id')).map(({ room_id }) => room_id));
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
    let pick = 0;

    for (const room of savedRooms) {
      if (!room.is_active || scheduled.has(room.id)) continue;
      const seats = await trx('seats').where({ room_id: room.id, is_active: true })
        .select('id', 'room_id', 'row_label', 'column_number', 'span', 'seat_type');
      if (!seats.length) continue;

      for (const offset of scheduleDays) {
        const day = new Date(`${today}T00:00:00Z`);
        day.setUTCDate(day.getUTCDate() + offset);
        const date = day.toISOString().slice(0, 10);
        let previousEnd = 0;
        for (const [index, slot] of slots.entries()) {
          const movie = movies[pick++ % movies.length];
          const startsAt = new Date(`${date}T${slot}:00+07:00`);
          const endsAt = new Date(startsAt.getTime() + movie.duration_minutes * 60000);
          if (startsAt.getTime() < previousEnd + turnaroundMinutes * 60000) continue;
          previousEnd = endsAt.getTime();
          const format = room.screen_type === 'imax' ? 'IMAX' : room.supports_3d && index % 2 ? '3D' : '2D';
          const [showtime] = await trx('showtimes').insert({
            movie_id: movie.id, room_id: room.id, cinema_id: room.cinema_id,
            format, starts_at: startsAt, ends_at: endsAt, status: 'on_sale',
          }).returning('id');
          await trx('showtime_seats').insert(seats.map(({ id, ...seat }) => ({
            ...seat, seat_id: id, showtime_id: showtime.id, status: 'available',
          })));
        }
      }
    }
  });
}
