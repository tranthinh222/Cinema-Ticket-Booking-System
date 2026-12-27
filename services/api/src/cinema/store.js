import { randomUUID } from 'node:crypto';
import { createPaginationMetadata } from '../middlewares/paginate.js';
import { cinemaOutput, roomOutput, seatOutput } from './schemas.js';

const cinemaColumns = Object.keys(cinemaOutput.shape);
const roomColumns = Object.keys(roomOutput.shape);
const seatColumns = Object.keys(seatOutput.shape);

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

export function cinemaDatabaseError(error) {
  switch (error.code) {
    case '23503':
      return httpError(409, 'The record is referenced by another resource');
    case '23505':
      return httpError(409, 'A record already uses this name, slug or seat position');
    case '23P01':
      return httpError(409, 'Seats overlap');
    default:
      return error;
  }
}

async function find(query, resource, columns) {
  const record = await query.first(columns);
  if (!record) throw httpError(404, `${resource} not found`);
  return record;
}

async function page(query, pagination, columns, order = (rows) => rows) {
  const [{ count }] = await query.clone().count('* as count');
  const data = await order(query.select(columns)).orderBy('id').limit(pagination.limit).offset(pagination.offset);
  return { data, pagination: createPaginationMetadata(pagination, Number(count)) };
}

function rowNumber(label) {
  if (!/^[A-Z]{1,7}$/.test(label)) return Infinity;
  let number = 0;
  for (const letter of label) number = number * 26 + letter.charCodeAt(0) - 64;
  return number;
}

function byPosition(left, right) {
  return rowNumber(left.row_label) - rowNumber(right.row_label)
    || left.row_label.localeCompare(right.row_label)
    || left.column_number - right.column_number;
}

const spanFor = (type) => type === 'couple' ? 2 : 1;
const maxRangeEnd = 2_147_483_647;

function validateBounds(seat, room) {
  const end = seat.column_number + seat.span;
  if (rowNumber(seat.row_label) > room.total_rows || end - 1 > room.total_columns || end > maxRangeEnd) {
    throw httpError(422, 'Seat is outside the room grid');
  }
}

function validateOverlap(seats) {
  const sorted = [...seats].sort(byPosition);
  for (let index = 1; index < sorted.length; index++) {
    const previous = sorted[index - 1];
    const seat = sorted[index];
    if (previous.row_label === seat.row_label && previous.column_number + previous.span > seat.column_number) {
      throw httpError(409, 'Seats overlap');
    }
  }
}

function seatValues({ id, room_id, ...fields }) {
  return fields;
}

async function changeSeats(trx, room, edits) {
  const existing = await trx('seats').where({ room_id: room.id }).select(seatColumns);
  const original = new Map(existing.map((seat) => [seat.id, seat]));
  const updated = new Map();
  const changes = edits.map(({ id, ...fields }) => {
    const previous = original.get(id);
    if (id !== undefined && !previous) throw httpError(404, 'Seat not found');

    const type = fields.seat_type ?? previous?.seat_type ?? 'standard';
    const span = fields.span ?? spanFor(type);
    if (span !== spanFor(type)) throw httpError(422, 'Seat span does not match seat type');
    const seat = {
      ...previous,
      ...fields,
      room_id: room.id,
      seat_type: type,
      span,
      is_active: fields.is_active ?? previous?.is_active ?? true,
    };
    validateBounds(seat, room);
    if (previous) updated.set(id, seat);
    return seat;
  });
  validateOverlap([
    ...existing.filter(({ id }) => !updated.has(id)),
    ...changes,
  ]);

  // The exclusion constraint is immediate. Park seats whose occupied interval
  // changes so a valid batch can swap positions without replacing seat IDs.
  const moved = [...updated.values()].filter((seat) => {
    const previous = original.get(seat.id);
    return previous.row_label !== seat.row_label || previous.column_number !== seat.column_number
      || previous.span !== seat.span;
  });
  if (moved.length) {
    const prefix = `__seat_edit_${randomUUID()}_`;
    await trx('seats').where({ room_id: room.id }).whereIn('id', moved.map(({ id }) => id))
      .update({ row_label: trx.raw('? || id::text', [prefix]) });
  }

  const result = [];
  for (const seat of changes) {
    const query = seat.id === undefined
      ? trx('seats').insert({ ...seatValues(seat), room_id: room.id })
      : trx('seats').where({ id: seat.id, room_id: room.id }).update(seatValues(seat));
    const [saved] = await query.returning(seatColumns);
    result.push(saved);
  }
  return result;
}

export function createCinemaStore(db) {
  const cinemaQuery = (id) => db('cinemas').where({ id });
  const roomQuery = (connection, { cinemaId, roomId }) => connection('rooms')
    .where({ cinema_id: cinemaId, id: roomId });
  const seatQuery = (connection, { roomId, seatId }) => connection('seats')
    .where({ room_id: roomId, id: seatId });

  async function withLockedRoom(params, action) {
    return db.transaction(async (trx) => {
      const room = await find(roomQuery(trx, params).forUpdate(), 'Room', roomColumns);
      return action(trx, room);
    });
  }

  async function editSeats(params, edits) {
    return withLockedRoom(params, (trx, room) => changeSeats(trx, room, edits));
  }

  return {
    listCinemas: (params, body, pagination) => page(db('cinemas'), pagination, cinemaColumns),
    getCinema: ({ cinemaId }) => find(cinemaQuery(cinemaId), 'Cinema', cinemaColumns),
    async createCinema(params, body) {
      const [cinema] = await db('cinemas').insert(body).returning(cinemaColumns);
      return cinema;
    },
    async updateCinema({ cinemaId }, body) {
      const [cinema] = await cinemaQuery(cinemaId).update({ ...body, updated_at: db.fn.now() }).returning(cinemaColumns);
      if (!cinema) throw httpError(404, 'Cinema not found');
      return cinema;
    },
    async deleteCinema({ cinemaId }) {
      if (!(await cinemaQuery(cinemaId).del())) throw httpError(404, 'Cinema not found');
    },
    async listRooms({ cinemaId }, body, pagination) {
      await find(cinemaQuery(cinemaId), 'Cinema', 'id');
      return page(db('rooms').where({ cinema_id: cinemaId }), pagination, roomColumns);
    },
    getRoom: (params) => find(roomQuery(db, params), 'Room', roomColumns),
    createRoom({ cinemaId }, body) {
      return db.transaction(async (trx) => {
        await find(trx('cinemas').where({ id: cinemaId }).forKeyShare(), 'Cinema', 'id');
        const [room] = await trx('rooms').insert({ ...body, cinema_id: cinemaId }).returning(roomColumns);
        return room;
      });
    },
    updateRoom(params, body) {
      return withLockedRoom(params, async (trx, room) => {
        if (body.total_rows < room.total_rows || body.total_columns < room.total_columns) {
          const seats = await trx('seats').where({ room_id: room.id }).select('row_label', 'column_number', 'span');
          for (const seat of seats) validateBounds(seat, { ...room, ...body });
        }
        const [saved] = await roomQuery(trx, params).update({ ...body, updated_at: trx.fn.now() }).returning(roomColumns);
        return saved;
      });
    },
    async deleteRoom(params) {
      if (!(await roomQuery(db, params).del())) throw httpError(404, 'Room not found');
    },
    async listSeats(params, body, pagination) {
      await find(roomQuery(db, params), 'Room', 'id');
      const query = db('seats').where({ room_id: params.roomId });
      return page(query, pagination, seatColumns, (rows) => rows
        .orderByRaw('length(row_label), row_label COLLATE "C"').orderBy('column_number'));
    },
    async getSeat(params) {
      await find(roomQuery(db, params), 'Room', 'id');
      return find(seatQuery(db, params), 'Seat', seatColumns);
    },
    async createSeat(params, body) {
      const [seat] = await editSeats(params, [body]);
      return seat;
    },
    async updateSeat(params, body) {
      const [seat] = await editSeats(params, [{ ...body, id: params.seatId }]);
      return seat;
    },
    async updateSeats(params, { seats }) {
      return { data: await editSeats(params, seats) };
    },
    deleteSeat(params) {
      return withLockedRoom(params, async (trx) => {
        if (!(await seatQuery(trx, params).del())) throw httpError(404, 'Seat not found');
      });
    },
  };
}
