// Revenue is attributed to the local showtime date. Only applied payment
// events count; a booking's status alone never proves that money was received.
export function createSalesReportStore(database) {
  return async function salesReport({ from, to, movieId, cinemaId }) {
    const { rows } = await database.raw(`
      WITH selected AS (
        SELECT s.id, s.movie_id, s.cinema_id, (s.starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS day,
          m.title AS movie_title, c.name AS cinema_name
        FROM showtimes s
        JOIN movies m ON m.id = s.movie_id
        JOIN cinemas c ON c.id = s.cinema_id
        WHERE (s.starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN ?::date AND ?::date
          AND (?::integer IS NULL OR s.movie_id = ?::integer)
          AND (?::integer IS NULL OR s.cinema_id = ?::integer)
      ), capacity AS (
        SELECT ss.showtime_id, count(*)::integer AS seats FROM showtime_seats ss
        JOIN selected s ON s.id = ss.showtime_id GROUP BY ss.showtime_id
      ), sold AS (
        SELECT t.showtime_id, count(*)::integer AS tickets FROM tickets t
        JOIN selected s ON s.id = t.showtime_id
        WHERE t.status = 'active' GROUP BY t.showtime_id
      ), paid_bookings AS (
        SELECT DISTINCT booking_id FROM payment_events
        WHERE outcome = 'applied' AND type = 'payment.succeeded'
      ), sold_tickets AS (
        SELECT t.showtime_id, count(*)::integer AS tickets FROM tickets t
        JOIN selected s ON s.id = t.showtime_id
        JOIN paid_bookings paid ON paid.booking_id = t.booking_id
        GROUP BY t.showtime_id
      ), money AS (
        SELECT b.showtime_id,
          coalesce(sum(pe.amount), 0)::bigint AS revenue
        FROM payment_events pe JOIN bookings b ON b.id = pe.booking_id
        JOIN selected s ON s.id = b.showtime_id
        WHERE pe.outcome = 'applied' AND pe.type = 'payment.succeeded' GROUP BY b.showtime_id
      )
      SELECT s.day::text, s.movie_id, s.movie_title, s.cinema_id, s.cinema_name,
        coalesce(capacity.seats, 0) AS capacity, coalesce(sold.tickets, 0) AS tickets,
        coalesce(sold_tickets.tickets, 0) AS sold_tickets,
        coalesce(money.revenue, 0) AS revenue
      FROM selected s
      LEFT JOIN capacity ON capacity.showtime_id = s.id
      LEFT JOIN sold ON sold.showtime_id = s.id
      LEFT JOIN sold_tickets ON sold_tickets.showtime_id = s.id
      LEFT JOIN money ON money.showtime_id = s.id
      ORDER BY s.day, s.movie_title, s.cinema_name
    `, [from, to, movieId ?? null, movieId ?? null, cinemaId ?? null, cinemaId ?? null]);

    const summary = { revenue: 0, tickets: 0, soldTickets: 0, capacity: 0, occupancyPercent: 0 };
    const byDay = new Map();
    const byMovie = new Map();
    const byCinema = new Map();
    for (const row of rows) {
      const values = { revenue: Number(row.revenue), tickets: Number(row.tickets), soldTickets: Number(row.sold_tickets), capacity: Number(row.capacity) };
      add(summary, values);
      addGroup(byDay, row.day, { day: row.day }, values);
      addGroup(byMovie, row.movie_id, { id: row.movie_id, name: row.movie_title }, values);
      addGroup(byCinema, row.cinema_id, { id: row.cinema_id, name: row.cinema_name }, values);
    }
    return {
      period: { from, to }, summary: finish(summary),
      byDay: [...byDay.values()].map(finish),
      byMovie: [...byMovie.values()].map(finish),
      byCinema: [...byCinema.values()].map(finish),
    };
  };
}

function add(target, values) {
  target.revenue += values.revenue;
  target.tickets += values.tickets;
  target.soldTickets += values.soldTickets;
  target.capacity += values.capacity;
}

function addGroup(map, key, identity, values) {
  if (!map.has(key)) map.set(key, { ...identity, revenue: 0, tickets: 0, soldTickets: 0, capacity: 0 });
  add(map.get(key), values);
}

function finish(row) {
  return { ...row, occupancyPercent: row.capacity ? Math.round(row.tickets * 10_000 / row.capacity) / 100 : 0 };
}
