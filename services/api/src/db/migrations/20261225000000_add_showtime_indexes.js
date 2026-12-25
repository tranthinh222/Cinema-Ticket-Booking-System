// Performance indexes for showtime scheduling, public listing, seat maps and hold lookup.
export async function up(knex) {
  await knex.raw(`
    CREATE INDEX IF NOT EXISTS showtimes_room_id_starts_at_idx
      ON showtimes (room_id, starts_at)
      WHERE status <> 'cancelled';

    CREATE INDEX IF NOT EXISTS showtimes_status_starts_at_idx
      ON showtimes (status, starts_at);

    CREATE INDEX IF NOT EXISTS showtimes_movie_id_starts_at_idx
      ON showtimes (movie_id, starts_at);

    CREATE INDEX IF NOT EXISTS showtimes_cinema_id_starts_at_idx
      ON showtimes (cinema_id, starts_at);

    CREATE INDEX IF NOT EXISTS seat_holds_showtime_id_idx
      ON seat_holds (showtime_id);

    CREATE INDEX IF NOT EXISTS showtime_seats_hold_id_idx
      ON showtime_seats (hold_id)
      WHERE hold_id IS NOT NULL;
  `);
}

export async function down(knex) {
  await knex.raw(`
    DROP INDEX IF EXISTS showtime_seats_hold_id_idx;
    DROP INDEX IF EXISTS seat_holds_showtime_id_idx;
    DROP INDEX IF EXISTS showtimes_cinema_id_starts_at_idx;
    DROP INDEX IF EXISTS showtimes_movie_id_starts_at_idx;
    DROP INDEX IF EXISTS showtimes_status_starts_at_idx;
    DROP INDEX IF EXISTS showtimes_room_id_starts_at_idx;
  `);
}
