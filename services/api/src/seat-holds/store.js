import { createHash, randomBytes } from 'node:crypto';
import { HttpError } from '../errors/httpError.js';

export const HOLD_MINUTES = 10;

const hashToken = (token) => createHash('sha256').update(token).digest('hex');

const holdErrors = {
  SHOWTIME_NOT_FOUND: () => new HttpError(404, 'Showtime not found', { code: 'SHOWTIME_NOT_FOUND' }),
  SHOWTIME_NOT_ON_SALE: () => new HttpError(409, 'Showtime is not on sale', { code: 'SHOWTIME_NOT_ON_SALE' }),
  SEAT_NOT_FOUND: () => new HttpError(404, 'Some seats do not exist in this showtime', { code: 'SEAT_NOT_FOUND' }),
  SEATS_UNAVAILABLE: () => new HttpError(409, 'Some seats are no longer available', { code: 'SEATS_UNAVAILABLE' }),
};

// A held seat whose hold was released or has expired counts as available again,
// so nothing needs to clean up expired holds. Expects the aliases ss (showtime_seats)
// and h (seat_holds, left joined).
const EFFECTIVE_STATUS = `CASE WHEN ss.status = 'held'
  AND (h.released_at IS NOT NULL OR h.expires_at <= now())
  THEN 'available' ELSE ss.status END`;

export function createSeatHoldStore(database, { seatEvents } = {}) {
  return {
    async showtimeExists(showtimeId) {
      const showtime = await database('showtimes').where({ id: showtimeId }).first('id');
      return Boolean(showtime);
    },

    async listShowtimeSeats(showtimeId) {
      const showtime = await database('showtimes').where({ id: showtimeId }).first('id');
      if (!showtime) throw holdErrors.SHOWTIME_NOT_FOUND();

      const seats = await database('showtime_seats as ss')
        .leftJoin('seat_holds as h', 'h.id', 'ss.hold_id')
        .where('ss.showtime_id', showtimeId)
        .orderBy(['ss.row_label', 'ss.column_number'])
        .select('ss.seat_id', 'ss.row_label', 'ss.column_number', 'ss.span', 'ss.seat_type',
          database.raw(`${EFFECTIVE_STATUS} AS status`));
      return { data: seats };
    },

    // All-or-nothing: either every seat is held or none. Rows are locked in seat_id
    // order so parallel requests cannot hold the same seat or deadlock.
    // userId is null for guests. The raw token is returned once; only its hash is stored.
    async holdSeats({ showtimeId, userId, seatIds }) {
      const token = randomBytes(32).toString('base64url');
      const tokenHash = hashToken(token);
      const result = await database.transaction(async (tx) => {
        const showtime = await tx('showtimes').where({ id: showtimeId }).first('status');
        if (!showtime) return { error: 'SHOWTIME_NOT_FOUND' };
        if (showtime.status !== 'on_sale') return { error: 'SHOWTIME_NOT_ON_SALE' };

        const locked = await tx('showtime_seats')
          .where({ showtime_id: showtimeId })
          .whereIn('seat_id', seatIds)
          .orderBy('seat_id')
          .forUpdate()
          .select('seat_id');
        if (locked.length !== seatIds.length) return { error: 'SEAT_NOT_FOUND' };

        const seats = await tx('showtime_seats as ss')
          .leftJoin('seat_holds as h', 'h.id', 'ss.hold_id')
          .where('ss.showtime_id', showtimeId)
          .whereIn('ss.seat_id', seatIds)
          .select(tx.raw(`${EFFECTIVE_STATUS} AS status`));
        if (seats.some((seat) => seat.status !== 'available')) return { error: 'SEATS_UNAVAILABLE' };

        const [hold] = await tx('seat_holds').insert({
          showtime_id: showtimeId,
          user_id: userId,
          token_hash: tokenHash,
          expires_at: tx.raw('now() + make_interval(mins => ?)', [HOLD_MINUTES]),
        }, ['id', 'expires_at']);

        await tx('showtime_seats')
          .where({ showtime_id: showtimeId })
          .whereIn('seat_id', seatIds)
          .update({ status: 'held', hold_id: hold.id, updated_at: tx.fn.now() });

        return { hold };
      });
      if (result.error) throw holdErrors[result.error]();
      seatEvents?.publish({
        showtimeId,
        reason: 'held',
        seatIds,
        status: 'held',
      });
      return {
        id: result.hold.id,
        token,
        showtime_id: showtimeId,
        seat_ids: seatIds,
        expires_at: result.hold.expires_at,
      };
    },

    // A wrong token gets the same answer as an unknown hold.
    async releaseHold(holdId, token) {
      if (!token) throw new HttpError(400, 'X-Hold-Token header is required', { code: 'HOLD_TOKEN_REQUIRED' });
      const released = await database.transaction(async (tx) => {
        const hold = await tx('seat_holds')
          .where({ id: holdId, token_hash: hashToken(token) }).first('id', 'showtime_id');
        if (!hold) return null;

        await tx('seat_holds').where({ id: holdId }).whereNull('released_at')
          .update({ released_at: tx.fn.now() });
        const updatedSeats = await tx('showtime_seats').where({ hold_id: holdId, status: 'held' })
          .update({ status: 'available', hold_id: null, updated_at: tx.fn.now() })
          .returning('seat_id');
        return {
          showtimeId: hold.showtime_id,
          seatIds: updatedSeats.map((row) => (typeof row === 'object' ? row.seat_id : row)),
        };
      });
      if (!released) throw new HttpError(404, 'Hold not found', { code: 'HOLD_NOT_FOUND' });
      if (released.seatIds.length > 0) {
        seatEvents?.publish({
          showtimeId: released.showtimeId,
          reason: 'released',
          seatIds: released.seatIds,
          status: 'available',
        });
      }
    },
  };
}