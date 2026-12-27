import { createHash, timingSafeEqual } from 'node:crypto';
import { HttpError } from '../errors/httpError.js';

function hashHoldToken(token) {
  return createHash('sha256').update(String(token)).digest('hex');
}

function tokensMatch(providedToken, expectedHash) {
  if (typeof providedToken !== 'string' || !providedToken || typeof expectedHash !== 'string' || !expectedHash) {
    return false;
  }
  const actual = Buffer.from(hashHoldToken(providedToken), 'utf8');
  const expected = Buffer.from(expectedHash.toLowerCase(), 'utf8');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/**
 * Decouples booking creation from internal seat-holds implementation details.
 * Returns a normalized contract: { holdId, showtimeId, userId, seats }.
 */
export function createDefaultHoldAdapter() {
  return {
    async verifyAndLockHold(trx, { holdId, holdToken, userId = null }) {
      if (typeof holdToken !== 'string' || !holdToken.trim()) {
        throw new HttpError(400, 'Hold token is required', { code: 'HOLD_TOKEN_REQUIRED' });
      }

      const hold = await trx('seat_holds')
        .where({ id: holdId })
        .forUpdate()
        .first(
          'id',
          'showtime_id',
          'user_id',
          'token_hash',
          'expires_at',
          trx.raw('(released_at IS NULL AND expires_at > now()) AS is_active'),
        );

      if (!hold || !tokensMatch(holdToken.trim(), hold.token_hash)) {
        throw new HttpError(404, 'Hold not found', { code: 'HOLD_NOT_FOUND' });
      }

      if (hold.user_id !== null && hold.user_id !== userId) {
        throw new HttpError(403, 'Hold belongs to another user', { code: 'HOLD_FORBIDDEN' });
      }

      if (!hold.is_active) {
        throw new HttpError(409, 'Seat hold has expired or been released', { code: 'HOLD_EXPIRED' });
      }

      const seats = await trx('showtime_seats')
        .where({
          showtime_id: hold.showtime_id,
          hold_id: hold.id,
          status: 'held',
        })
        .orderBy(['row_label', 'column_number'])
        .select('seat_id', 'row_label', 'column_number', 'span', 'seat_type');

      if (seats.length === 0) {
        throw new HttpError(409, 'No held seats found for this hold', { code: 'HOLD_SEATS_UNAVAILABLE' });
      }

      return {
        holdId: hold.id,
        showtimeId: hold.showtime_id,
        userId: hold.user_id,
        ...(hold.expires_at !== undefined ? { expiresAt: hold.expires_at } : {}),
        seats: seats.map((seat) => ({
          seatId: seat.seat_id,
          seatType: seat.seat_type,
          rowLabel: seat.row_label,
          columnNumber: seat.column_number,
          span: seat.span,
        })),
      };
    },
  };
}
