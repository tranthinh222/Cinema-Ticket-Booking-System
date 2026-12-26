// Ten more demo cinemas with two rooms each, so the chain reaches twenty cinemas.
// Names, addresses and phone numbers are made up. These rooms get seats but no demo showtimes:
// a day already holds about 80 screenings, close to the customer page's 100-showtime request.
//
// Idempotent: everything is inserted with ON CONFLICT DO NOTHING.

const cinemas = [
  { slug: 'cinema-demo-long-bien', name: 'Rạp mẫu Long Biên', city: 'Hà Nội', address: '8 đường Nguyễn Văn Cừ, quận Long Biên', phone: '02400000103' },
  { slug: 'cinema-demo-cau-giay', name: 'Rạp mẫu Cầu Giấy', city: 'Hà Nội', address: '120 đường Xuân Thủy, quận Cầu Giấy', phone: '02400000104' },
  { slug: 'cinema-demo-phu-nhuan', name: 'Rạp mẫu Phú Nhuận', city: 'TP. Hồ Chí Minh', address: '55 đường Phan Xích Long, quận Phú Nhuận', phone: '02800000203' },
  { slug: 'cinema-demo-binh-thanh', name: 'Rạp mẫu Bình Thạnh', city: 'TP. Hồ Chí Minh', address: '300 đường Điện Biên Phủ, quận Bình Thạnh', phone: '02800000204' },
  { slug: 'cinema-demo-tran-phu', name: 'Rạp mẫu Trần Phú', city: 'Nha Trang', address: '40 đường Trần Phú, phường Lộc Thọ', phone: '02580000701' },
  { slug: 'cinema-demo-bai-truoc', name: 'Rạp mẫu Bãi Trước', city: 'Vũng Tàu', address: '18 đường Quang Trung, phường 1', phone: '02540000801' },
  { slug: 'cinema-demo-ho-xuan-huong', name: 'Rạp mẫu Hồ Xuân Hương', city: 'Đà Lạt', address: '6 đường Nguyễn Thị Minh Khai, phường 1', phone: '02630000901' },
  { slug: 'cinema-demo-quy-nhon', name: 'Rạp mẫu Ghềnh Ráng', city: 'Quy Nhơn', address: '25 đường An Dương Vương, phường Nguyễn Văn Cừ', phone: '02560001001' },
  { slug: 'cinema-demo-bai-chay', name: 'Rạp mẫu Bãi Cháy', city: 'Hạ Long', address: '70 đường Hạ Long, phường Bãi Cháy', phone: '02030001101' },
  { slug: 'cinema-demo-buon-ma-thuot', name: 'Rạp mẫu Cao Nguyên', city: 'Buôn Ma Thuột', address: '14 đường Lê Duẩn, phường Tân Thành', phone: '02620001201' },
];

const rooms = [
  { name: 'Phòng 01', screen_type: 'standard', supports_3d: false, total_rows: 9, total_columns: 14, vipRows: 3, coupleRows: 1, aisleAfter: 7 },
  { name: 'Phòng 02', screen_type: 'standard', supports_3d: true, total_rows: 11, total_columns: 16, vipRows: 3, coupleRows: 1, aisleAfter: 8 },
];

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
      if (column <= aisleAfter + 1 && column + span - 1 >= aisleAfter + 1) continue;
      seats.push({ room_id: roomId, row_label: rowLabel(row), column_number: column, seat_type, span });
      column += span - 1;
    }
  }
  return seats;
}

export async function seed(knex) {
  await knex.transaction(async (trx) => {
    await trx('cinemas').insert(cinemas).onConflict('slug').ignore();
    const seeded = await trx('cinemas').whereIn('slug', cinemas.map(({ slug }) => slug)).select('id');
    await trx('rooms').insert(seeded.flatMap(({ id }) => rooms.map(({ name, screen_type, supports_3d, total_rows, total_columns }) => ({
      cinema_id: id, name, screen_type, supports_3d, total_rows, total_columns,
    })))).onConflict(['cinema_id', 'name']).ignore();

    const savedRooms = await trx('rooms')
      .whereIn('cinema_id', seeded.map(({ id }) => id))
      .whereIn('name', rooms.map(({ name }) => name))
      .select('id', 'name', 'total_rows', 'total_columns');
    for (const room of savedRooms) {
      const plan = rooms.find(({ name }) => name === room.name);
      // Leave rooms an admin has resized alone.
      if (room.total_rows !== plan.total_rows || room.total_columns !== plan.total_columns) continue;
      await trx('seats').insert(seatLayout(room.id, plan)).onConflict(['room_id', 'row_label', 'column_number']).ignore();
    }
  });
}
