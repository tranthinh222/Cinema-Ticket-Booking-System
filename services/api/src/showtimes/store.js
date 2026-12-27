import { HttpError } from '../errors/httpError.js';
import { createPaginationMetadata } from '../middlewares/paginate.js';

const columns = [
  'id', 'movie_id', 'room_id', 'cinema_id', 'format', 'starts_at', 'ends_at', 'status',
  'created_at', 'updated_at',
];

// Minutes kept free between two showtimes of the same room (cleaning, ads, entry).
export const TURNAROUND_MINUTES = 15;

// Allowed manual/API transitions. started and completed are also advanced automatically
// when showtimes are read so no separate cron daemon is required.
const transitions = {
  scheduled: ['on_sale', 'cancelled'],
  on_sale: ['started', 'cancelled'],
  started: ['completed'],
};

const showtimeNotFound = () => new HttpError(404, 'Showtime not found', { code: 'SHOWTIME_NOT_FOUND' });

// Pure helper: computes the lifecycle status a showtime should have at `now`.
export function effectiveLifecycleStatus(showtime, now = new Date()) {
  const { status, starts_at: startsAt, ends_at: endsAt } = showtime;
  const nowMs = now.getTime();
  if ((status === 'on_sale' || status === 'started') && new Date(endsAt).getTime() <= nowMs) {
    return 'completed';
  }
  if (status === 'on_sale' && new Date(startsAt).getTime() <= nowMs) {
    return 'started';
  }
  return status;
}

// Advances overdue showtimes in PostgreSQL before reads. Only updates rows that actually
// need changing so common reads do not rewrite anything.
async function syncLifecycleStatuses(db) {
  await db('showtimes')
    .whereIn('status', ['on_sale', 'started'])
    .andWhere('ends_at', '<=', db.fn.now())
    .update({ status: 'completed', updated_at: db.fn.now() });

  await db('showtimes')
    .where({ status: 'on_sale' })
    .andWhere('starts_at', '<=', db.fn.now())
    .andWhere('ends_at', '>', db.fn.now())
    .update({ status: 'started', updated_at: db.fn.now() });
}

// Showtime columns plus the names a customer screen needs (movie, room, cinema).
function withNames(query) {
  return query
    .join('movies as m', 'm.id', 's.movie_id')
    .join('rooms as r', 'r.id', 's.room_id')
    .join('cinemas as c', 'c.id', 's.cinema_id')
    .select(
      ...columns.map((column) => `s.${column}`),
      'm.title as movie_title', 'm.slug as movie_slug', 'm.poster_url as movie_poster_url',
      'm.duration_minutes', 'm.age_rating',
      'r.name as room_name', 'c.name as cinema_name', 'c.city as cinema_city',
    );
}

async function findRoom(trx, roomId, cinemaId) {
  const query = trx('rooms').where({ id: roomId, is_active: true });
  if (cinemaId !== undefined) query.where({ cinema_id: cinemaId });
  const room = await query.first('id', 'cinema_id', 'screen_type', 'supports_3d');
  if (!room) throw new HttpError(404, 'Room not found or inactive', { code: 'ROOM_NOT_FOUND' });
  return room;
}

async function findMovie(trx, movieId) {
  const movie = await trx('movies').where({ id: movieId }).whereNull('deleted_at').first('duration_minutes');
  if (!movie) throw new HttpError(404, 'Movie not found', { code: 'MOVIE_NOT_FOUND' });
  return movie;
}

function checkFormat(room, format) {
  const supported = format === '2D'
    || (format === '3D' && room.supports_3d)
    || (format === 'IMAX' && room.screen_type === 'imax');
  if (!supported) {
    throw new HttpError(422, 'Room does not support this format', { code: 'FORMAT_NOT_SUPPORTED' });
  }
}

function checkFuture(startsAt) {
  if (new Date(startsAt).getTime() <= Date.now()) {
    throw new HttpError(422, 'Showtime must start in the future', { code: 'STARTS_IN_PAST' });
  }
}

const endsAt = (trx, startsAt, minutes) => trx.raw('?::timestamptz + make_interval(mins => ?)', [startsAt, minutes]);

// A room shows one movie at a time. The room row is locked first so two parallel
// requests cannot both schedule the same slot. Cancelled showtimes free their slot.
async function checkRoomFree(trx, { roomId, startsAt, minutes, excludeId }) {
  await trx('rooms').where({ id: roomId }).forUpdate().first('id');
  const query = trx('showtimes')
    .where('room_id', roomId)
    .whereNot('status', 'cancelled')
    .whereRaw('starts_at < ?::timestamptz + make_interval(mins => ?)', [startsAt, minutes + TURNAROUND_MINUTES])
    .whereRaw('ends_at + make_interval(mins => ?) > ?::timestamptz', [TURNAROUND_MINUTES, startsAt]);
  if (excludeId !== undefined) query.whereNot('id', excludeId);
  const clash = await query.first('id');
  if (clash) {
    throw new HttpError(409, `Room already has showtime ${clash.id} in this period`, { code: 'SHOWTIME_OVERLAP' });
  }
}

// Copies the room's active seats into showtime_seats. The room row is locked so the
// layout cannot change while the snapshot is taken.
async function snapshotSeats(trx, { id, room_id: roomId }) {
  await trx('rooms').where({ id: roomId }).forUpdate().first('id');
  const { rowCount } = await trx.raw(`
    INSERT INTO showtime_seats (showtime_id, seat_id, room_id, row_label, column_number, span, seat_type)
    SELECT ?, id, room_id, row_label, column_number, span, seat_type
    FROM seats WHERE room_id = ? AND is_active
  `, [id, roomId]);
  if (rowCount === 0) throw new HttpError(409, 'Room has no active seats', { code: 'ROOM_HAS_NO_SEATS' });
}

async function changeStatus(trx, showtime, status) {
  if (!transitions[showtime.status]?.includes(status)) {
    throw new HttpError(409, `Cannot change status from ${showtime.status} to ${status}`,
      { code: 'INVALID_STATUS_TRANSITION' });
  }
  if (status === 'on_sale') await snapshotSeats(trx, showtime);
  const [saved] = await trx('showtimes').where({ id: showtime.id })
    .update({ status, updated_at: trx.fn.now() }).returning(columns);
  return saved;
}

export function createShowtimeStore(db) {
  return {
    async listShowtimes({ movie_id: movieId, cinema_id: cinemaId, format, status, from, to }, pagination) {
      await syncLifecycleStatuses(db);
      const query = db('showtimes as s');
      if (movieId) query.where('s.movie_id', movieId);
      if (cinemaId) query.where('s.cinema_id', cinemaId);
      if (format) query.where('s.format', format);
      if (status) query.where('s.status', status);
      if (from) query.where('s.starts_at', '>=', from);
      if (to) query.where('s.starts_at', '<', to);

      const [{ count }] = await query.clone().count('* as count');
      const data = await withNames(query).orderBy('s.starts_at').orderBy('s.id')
        .limit(pagination.limit).offset(pagination.offset);
      return { data, pagination: createPaginationMetadata(pagination, Number(count)) };
    },

    async getShowtime(id) {
      await syncLifecycleStatuses(db);
      const showtime = await withNames(db('showtimes as s').where('s.id', id)).first();
      if (!showtime) throw showtimeNotFound();
      return showtime;
    },

    // Lists confirmed, active tickets for a showtime so door staff can view who has
    // checked in. Missing showtimes and showtimes outside the caller's cinema both return 404.
    async listAttendees(showtimeId, cinemaScope) {
      await syncLifecycleStatuses(db);
      const showtimeQuery = withNames(db('showtimes as s')).where('s.id', showtimeId);
      const showtime = await cinemaScope.apply(showtimeQuery, 's.cinema_id').first();
      if (!showtime) throw showtimeNotFound();

      const rows = await db('tickets as t')
        .join('bookings as b', 'b.id', 't.booking_id')
        .join('showtime_seats as ss', function joinSeat() {
          this.on('ss.showtime_id', 't.showtime_id').andOn('ss.seat_id', 't.seat_id');
        })
        .leftJoin('users as u', 'u.id', 't.checked_in_by')
        .where({ 't.showtime_id': showtimeId, 't.status': 'active', 'b.status': 'confirmed' })
        .orderBy(['ss.row_label', 'ss.column_number', 't.id'])
        .select(
          't.id as ticket_id',
          'b.code as booking_code',
          'b.customer_name',
          'b.customer_phone',
          'b.customer_email',
          'ss.seat_id',
          'ss.row_label',
          'ss.column_number',
          'ss.span',
          'ss.seat_type',
          't.checked_in_at',
          't.checked_in_by',
          'u.full_name as checked_in_by_name',
        );

      const data = rows.map((row) => ({
        ticket_id: row.ticket_id,
        booking_code: row.booking_code,
        customer_name: row.customer_name,
        customer_phone: row.customer_phone,
        customer_email: row.customer_email,
        seat_id: row.seat_id,
        row_label: row.row_label,
        column_number: row.column_number,
        span: row.span,
        seat_type: row.seat_type,
        checked_in_at: row.checked_in_at,
        checked_in_by: row.checked_in_by ? { id: row.checked_in_by, full_name: row.checked_in_by_name ?? null } : null,
      }));

      const checkedIn = data.filter((item) => item.checked_in_at !== null).length;
      return {
        showtime,
        summary: {
          total: data.length,
          checked_in: checkedIn,
          not_checked_in: data.length - checkedIn,
        },
        data,
      };
    },

    // cinema_id comes from the room; ends_at is starts_at plus the movie's duration.
    createShowtime({ movie_id: movieId, room_id: roomId, format, starts_at: startsAt }) {
      checkFuture(startsAt);
      return db.transaction(async (trx) => {
        const room = await findRoom(trx, roomId);
        checkFormat(room, format);
        const movie = await findMovie(trx, movieId);
        await checkRoomFree(trx, { roomId, startsAt, minutes: movie.duration_minutes });
        const [saved] = await trx('showtimes').insert({
          movie_id: movieId,
          room_id: roomId,
          cinema_id: room.cinema_id,
          format,
          starts_at: startsAt,
          ends_at: endsAt(trx, startsAt, movie.duration_minutes),
        }).returning(columns);
        return saved;
      });
    },

    // Fields can only change while the showtime is scheduled, and the room must stay in the same cinema.
    updateShowtime(id, body) {
      return db.transaction(async (trx) => {
        const showtime = await trx('showtimes').where({ id }).forUpdate().first(columns);
        if (!showtime) throw showtimeNotFound();

        const { status, ...fields } = body;
        if (status) return changeStatus(trx, showtime, status);
        if (showtime.status !== 'scheduled') {
          throw new HttpError(409, 'Only scheduled showtimes can be edited', { code: 'SHOWTIME_NOT_EDITABLE' });
        }
        if (fields.starts_at !== undefined) checkFuture(fields.starts_at);

        const roomId = fields.room_id ?? showtime.room_id;
        if (fields.room_id !== undefined || fields.format !== undefined) {
          const room = await findRoom(trx, roomId, showtime.cinema_id);
          checkFormat(room, fields.format ?? showtime.format);
        }
        const changes = { ...fields, updated_at: trx.fn.now() };
        if (fields.movie_id !== undefined || fields.starts_at !== undefined || fields.room_id !== undefined) {
          const movie = await findMovie(trx, fields.movie_id ?? showtime.movie_id);
          const startsAt = fields.starts_at ?? showtime.starts_at;
          await checkRoomFree(trx, { roomId, startsAt, minutes: movie.duration_minutes, excludeId: id });
          changes.ends_at = endsAt(trx, startsAt, movie.duration_minutes);
        }
        const [saved] = await trx('showtimes').where({ id }).update(changes).returning(columns);
        return saved;
      });
    },
  };
}
