import { PricingError, resolveDayType, resolveTicketUnitPrice, SEAT_TYPES } from '@cinema/shared/pricing';

// Public data the assistant may talk about. Nothing here is personal: no users,
// bookings, phone numbers or emails ever reach the language model.

const TIME_ZONE = 'Asia/Ho_Chi_Minh';
const SHOWTIME_DAYS = 7;
const MAX_SHOWTIMES = 250;
const MAX_MOVIES = 40;

const dateTime = new Intl.DateTimeFormat('vi-VN', {
  timeZone: TIME_ZONE, weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
});
const dateOnly = new Intl.DateTimeFormat('vi-VN', { timeZone: TIME_ZONE, day: '2-digit', month: '2-digit', year: 'numeric' });
const money = new Intl.NumberFormat('vi-VN');

const ageRatings = { P: 'P (mọi lứa tuổi)', K: 'K (dưới 13 tuổi cần người lớn đi kèm)', T13: 'T13', T16: 'T16', T18: 'T18' };
const seatTypes = { standard: 'ghế thường', vip: 'ghế VIP', couple: 'ghế đôi' };
const dayTypes = { weekday: 'ngày thường', weekend: 'cuối tuần', holiday: 'ngày lễ' };

const CANCELLATION_POLICY = [
  'Chính sách hủy vé:',
  '- Hủy từ 24 giờ trở lên trước giờ chiếu: hoàn 100% tiền vé.',
  '- Hủy trong khoảng 3 đến dưới 24 giờ trước giờ chiếu: hoàn 70%.',
  '- Dưới 3 giờ trước giờ chiếu hoặc vé đã soát: không thể hủy.',
  '- Khách hàng hủy trong "Lịch sử đặt vé"; khách vãng lai hủy ở trang "Tra cứu vé" bằng mã đặt chỗ và số điện thoại.',
  '- Ghế được giữ 10 phút trong lúc thanh toán; quá thời gian ghế sẽ được nhả.',
].join('\n');

export async function loadAssistantFacts(database, now = new Date()) {
  const until = new Date(now.getTime() + SHOWTIME_DAYS * 86_400_000);
  const [movies, cinemas, showtimes, prices, combos] = await Promise.all([
    database('movies as m')
      .leftJoin('movie_genres as mg', 'mg.movie_id', 'm.id')
      .leftJoin('genres as g', 'g.id', 'mg.genre_id')
      .whereNull('m.deleted_at')
      .whereIn('m.status', ['now_showing', 'coming_soon'])
      .groupBy('m.id')
      .orderBy([{ column: 'm.status', order: 'desc' }, { column: 'm.release_date', order: 'desc' }])
      .limit(MAX_MOVIES)
      .select('m.id', 'm.title', 'm.status', 'm.duration_minutes', 'm.age_rating', 'm.release_date', 'm.director',
        database.raw("coalesce(string_agg(g.name, ', ' ORDER BY g.name), '') as genres")),
    database('cinemas').where({ is_active: true }).orderBy('name').select('name', 'city', 'address', 'phone'),
    database('showtimes as s')
      .join('movies as m', 'm.id', 's.movie_id')
      .join('cinemas as c', 'c.id', 's.cinema_id')
      .where('s.status', 'on_sale')
      .where('s.starts_at', '>', now)
      .where('s.starts_at', '<', until)
      .whereNull('m.deleted_at')
      .orderBy('s.starts_at')
      .limit(MAX_SHOWTIMES)
      .select('s.id', 's.starts_at', 's.format', 's.cinema_id', 'm.title', 'c.name as cinema'),
    // Chain-wide rows and per-cinema overrides; the overrides only feed each showtime's starting price.
    database('ticket_prices').orderBy(['format', 'seat_type', 'day_type'])
      .select('cinema_id', 'format', 'seat_type', 'day_type', 'price'),
    database('combos').where({ is_active: true }).orderBy('price').select('name', 'description', 'price'),
  ]);
  return { now, movies, cinemas, showtimes, prices, combos };
}

/**
 * Cheapest ticket for a showtime, priced the same way as a booking: the showtime's
 * day type, the cinema's override if any, otherwise the chain-wide price.
 * Holidays are not stored yet, so a holiday is priced as its weekday or weekend.
 */
export function cheapestTicketPrice(showtime, prices) {
  let dayType;
  try {
    dayType = resolveDayType(showtime.starts_at);
  } catch {
    return null;
  }
  let cheapest = null;
  for (const seatType of SEAT_TYPES) {
    try {
      const { price } = resolveTicketUnitPrice({
        cinemaId: showtime.cinema_id ?? null, format: showtime.format, seatType, dayType, ticketPrices: prices,
      });
      if (cheapest === null || Number(price) < cheapest) cheapest = Number(price);
    } catch (error) {
      if (!(error instanceof PricingError)) throw error;
    }
  }
  return cheapest;
}

export function formatAssistantFacts({ now, movies, cinemas, showtimes, prices, combos }) {
  const lines = [`Thời điểm hiện tại: ${dateTime.format(now)} (giờ Việt Nam).`, ''];

  const describe = (movie) => [
    movie.title,
    movie.genres && `thể loại ${movie.genres}`,
    `${movie.duration_minutes} phút`,
    `phân loại ${ageRatings[movie.age_rating] ?? movie.age_rating}`,
    movie.release_date && `khởi chiếu ${dateOnly.format(new Date(movie.release_date))}`,
    movie.director && `đạo diễn ${movie.director}`,
  ].filter(Boolean).join('; ');
  const showing = movies.filter((movie) => movie.status === 'now_showing');
  const coming = movies.filter((movie) => movie.status === 'coming_soon');
  lines.push('Phim đang chiếu:', ...(showing.length ? showing.map((movie) => `- ${describe(movie)}`) : ['- (không có)']), '');
  lines.push('Phim sắp chiếu:', ...(coming.length ? coming.map((movie) => `- ${describe(movie)}`) : ['- (không có)']), '');

  lines.push('Cụm rạp:', ...(cinemas.length
    ? cinemas.map((c) => `- ${c.name}: ${c.address}, ${c.city}${c.phone ? `; điện thoại ${c.phone}` : ''}`)
    : ['- (chưa có)']), '');

  lines.push(`Suất chiếu đang mở bán trong ${SHOWTIME_DAYS} ngày tới:`, ...(showtimes.length
    ? showtimes.map((s) => {
      const cheapest = cheapestTicketPrice(s, prices);
      const from = cheapest === null ? 'giá: xem khi chọn ghế' : `vé rẻ nhất ${money.format(cheapest)} đ`;
      return `- ${dateTime.format(new Date(s.starts_at))} | ${s.title} | ${s.format} | ${s.cinema} | ${from} | link đặt vé: /showtimes/${s.id}/seats`;
    })
    : ['- (không có suất nào đang mở bán)']), '');

  const chainPrices = prices.filter((p) => p.cinema_id === null || p.cinema_id === undefined);
  lines.push('Bảng giá vé chung (VND; một số rạp có giá riêng, giá đúng của từng suất là "vé rẻ nhất" ở danh sách suất chiếu):', ...(chainPrices.length
    ? chainPrices.map((p) => `- ${p.format}, ${seatTypes[p.seat_type] ?? p.seat_type}, ${dayTypes[p.day_type] ?? p.day_type}: ${money.format(p.price)} đ`)
    : ['- (chưa có)']), '');

  lines.push('Combo bắp nước:', ...(combos.length
    ? combos.map((c) => `- ${c.name}: ${money.format(c.price)} đ${c.description ? ` (${c.description})` : ''}`)
    : ['- (chưa có)']), '');

  lines.push(CANCELLATION_POLICY);
  return lines.join('\n');
}

/** Caches the facts briefly so a busy chat does not query the database on every message. */
export function createAssistantFactsLoader(database, { ttlMs = 60_000, now = () => new Date() } = {}) {
  let cached = null;
  let expiresAt = 0;
  let pending = null;
  return async function loadFacts() {
    const current = now();
    if (cached && current.getTime() < expiresAt) return cached;
    pending ??= loadAssistantFacts(database, current)
      .then((facts) => {
        cached = formatAssistantFacts(facts);
        expiresAt = current.getTime() + ttlMs;
        return cached;
      })
      .finally(() => { pending = null; });
    return pending;
  };
}
