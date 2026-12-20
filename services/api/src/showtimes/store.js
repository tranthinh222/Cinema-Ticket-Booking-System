import { HttpError } from '../errors/httpError.js';
import { createPaginationMetadata } from '../middlewares/paginate.js';

const columns = [
  'id', 'movie_id', 'room_id', 'cinema_id', 'format', 'starts_at', 'ends_at', 'status',
  'created_at', 'updated_at',
];

// Only these changes are allowed through the API. started and completed are not set here.
const transitions = { scheduled: ['on_sale', 'cancelled'], on_sale: ['cancelled'] };

const showtimeNotFound = () => new HttpError(404, 'Showtime not found', { code: 'SHOWTIME_NOT_FOUND' });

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

const endsAt = (trx, startsAt, minutes) => trx.raw('?::timestamptz + make_interval(mins => ?)', [startsAt, minutes]);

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
    async listShowtimes({ movie_id: movieId, cinema_id: cinemaId, status, from, to }, pagination) {
      const query = db('showtimes');
      if (movieId) query.where('movie_id', movieId);
      if (cinemaId) query.where('cinema_id', cinemaId);
      if (status) query.where('status', status);
      if (from) query.where('starts_at', '>=', from);
      if (to) query.where('starts_at', '<', to);

      const [{ count }] = await query.clone().count('* as count');
      const data = await query.select(columns).orderBy('starts_at').orderBy('id')
        .limit(pagination.limit).offset(pagination.offset);
      return { data, pagination: createPaginationMetadata(pagination, Number(count)) };
    },

    async getShowtime(id) {
      const showtime = await db('showtimes').where({ id }).first(columns);
      if (!showtime) throw showtimeNotFound();
      return showtime;
    },

    // cinema_id comes from the room; ends_at is starts_at plus the movie's duration.
    createShowtime({ movie_id: movieId, room_id: roomId, format, starts_at: startsAt }) {
      return db.transaction(async (trx) => {
        const room = await findRoom(trx, roomId);
        checkFormat(room, format);
        const movie = await findMovie(trx, movieId);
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

        if (fields.room_id !== undefined || fields.format !== undefined) {
          const room = await findRoom(trx, fields.room_id ?? showtime.room_id, showtime.cinema_id);
          checkFormat(room, fields.format ?? showtime.format);
        }
        const changes = { ...fields, updated_at: trx.fn.now() };
        if (fields.movie_id !== undefined || fields.starts_at !== undefined) {
          const movie = await findMovie(trx, fields.movie_id ?? showtime.movie_id);
          changes.ends_at = endsAt(trx, fields.starts_at ?? showtime.starts_at, movie.duration_minutes);
        }
        const [saved] = await trx('showtimes').where({ id }).update(changes).returning(columns);
        return saved;
      });
    },
  };
}