import { HttpError } from '../errors/httpError.js';

function validId(id) {
  return Number.isInteger(id) && id > 0 && id <= 2_147_483_647;
}

function forbidden(message) {
  return new HttpError(403, message, { code: 'FORBIDDEN' });
}

// Mount after authenticate, authorize and validation. The resolver, when used,
// returns a row with cinema_id from the database for the validated resource.
export function scopeToCinema({ resolveTarget } = {}) {
  if (resolveTarget !== undefined && typeof resolveTarget !== 'function') {
    throw new TypeError('resolveTarget must be a database resolver');
  }

  return async function enforceCinemaScope(req, res, next) {
    if (!req.user) {
      throw new HttpError(401, 'Authentication required', {
        code: 'AUTH_REQUIRED',
        headers: { 'WWW-Authenticate': 'Bearer' },
      });
    }

    const { role, cinema_id: assignedCinema } = req.user;
    const unrestricted = role === 'admin';
    if (!unrestricted && role !== 'manager' && role !== 'staff') {
      throw forbidden('You do not have access to cinema operations');
    }
    if (!unrestricted && !validId(assignedCinema)) {
      throw forbidden('No cinema is assigned to this account');
    }

    if (resolveTarget) {
      const target = await resolveTarget(res.locals.validated);
      if (!validId(target?.cinema_id) || (!unrestricted && target.cinema_id !== assignedCinema)) {
        throw new HttpError(404, 'Resource not found', { code: 'NOT_FOUND' });
      }
    }

    res.locals.cinemaScope = Object.freeze({
      cinemaId: unrestricted ? null : assignedCinema,
      // column is a server-owned identifier from the resource's table or join.
      apply(query, column = 'cinema_id') {
        return unrestricted ? query : query.where(column, assignedCinema);
      },
    });
    next();
  };
}

// Pass validated IDs. Include parent IDs when they are part of the route so an
// otherwise valid room or seat cannot be addressed under a different parent.
export function cinemaScopeTargets(database) {
  return {
    cinema(cinemaId) {
      return database('cinemas').where('id', cinemaId).first('id as cinema_id');
    },
    room(roomId, { cinemaId } = {}) {
      const query = database('rooms').where('id', roomId);
      if (cinemaId !== undefined) query.where('cinema_id', cinemaId);
      return query.first('cinema_id');
    },
    seat(seatId, { roomId, cinemaId } = {}) {
      const query = database('seats')
        .join('rooms', 'rooms.id', 'seats.room_id')
        .where('seats.id', seatId);
      if (roomId !== undefined) query.where('seats.room_id', roomId);
      if (cinemaId !== undefined) query.where('rooms.cinema_id', cinemaId);
      return query.first('rooms.cinema_id');
    },
  };
}
