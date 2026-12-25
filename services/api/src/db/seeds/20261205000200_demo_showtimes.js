// Fresh-database demo schedule. Never move existing screenings or their bookings.
export async function seed(knex) {
  await knex.transaction(async (trx) => {
    await trx.raw('LOCK TABLE showtimes IN SHARE ROW EXCLUSIVE MODE');
    const rooms = await trx('rooms as r')
      .join('cinemas as c', 'c.id', 'r.cinema_id')
      .whereIn('c.slug', ['cinema-demo-sao-mai', 'cinema-demo-hai-au'])
      .whereIn('r.name', ['Phòng mẫu 01', 'Phòng mẫu IMAX'])
      .where('r.is_active', true)
      .orderBy('r.id')
      .select('r.id', 'r.cinema_id', 'r.screen_type');
    if (!rooms.length) throw new Error('Seed demo rooms before demo showtimes.');

    const now = new Date();
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(now);
    const slots = [9, 12, 15, 18]; // Three hours per slot leaves at least 23 minutes between demo movies.
    const groups = [
      { status: 'ended', offset: -14, rounds: 2 },
      { status: 'now_showing', offset: 0, rounds: 4 },
      { status: 'coming_soon', offset: 14, rounds: 2 },
    ];
    for (const group of groups) {
      const movies = await trx('movies').where({ status: group.status }).whereNull('deleted_at').orderBy('id');
      const existing = await trx('showtimes').whereIn('movie_id', movies.map(movie => movie.id)).select('movie_id');
      const alreadyScheduled = new Set(existing.map(row => row.movie_id));
      for (let index = 0; index < movies.length * group.rounds; index++) {
        const movie = movies[index % movies.length];
        if (alreadyScheduled.has(movie.id)) continue;
        const room = rooms[index % rooms.length];
        const slot = Math.floor(index / rooms.length);
        const day = new Date(`${today}T00:00:00Z`);
        day.setUTCDate(day.getUTCDate() + group.offset + Math.floor(slot / slots.length));
        const date = day.toISOString().slice(0, 10);
        const startsAt = new Date(`${date}T${String(slots[slot % slots.length]).padStart(2, '0')}:00:00+07:00`);
        const endsAt = new Date(startsAt.getTime() + movie.duration_minutes * 60000);
        if (movie.duration_minutes > 160) throw new Error('Demo movie exceeds its slot duration.');
        const overlap = await trx('showtimes').where({ room_id: room.id }).whereNot('status', 'cancelled')
          .where('starts_at', '<', new Date(endsAt.getTime() + 20 * 60000))
          .where('ends_at', '>', new Date(startsAt.getTime() - 20 * 60000)).first('id');
        if (overlap) continue;
        const [showtime] = await trx('showtimes').insert({
          movie_id: movie.id, room_id: room.id, cinema_id: room.cinema_id,
          format: room.screen_type === 'imax' ? 'IMAX' : '2D',
          starts_at: startsAt, ends_at: endsAt,
          status: endsAt <= now ? 'completed' : startsAt <= now ? 'started' : 'on_sale',
        }).returning('id');
        const seats = await trx('seats').where({ room_id: room.id, is_active: true })
          .select('id', 'room_id', 'row_label', 'column_number', 'span', 'seat_type');
        if (!seats.length) throw new Error('Seed demo seats before demo showtimes.');
        await trx('showtime_seats').insert(seats.map(({ id, ...seat }) => ({
          ...seat, seat_id: id, showtime_id: showtime.id, status: 'available',
        })));
      }
    }
  });
}
