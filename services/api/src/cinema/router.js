import { Router } from 'express';
import { z } from 'zod';
import { paginate, paginationQuerySchema } from '../middlewares/paginate.js';
import { validate } from '../middlewares/validate.js';
import { jsonResponse } from '../openapi/schemas.js';
import {
  cinemaInput, cinemaOutput, cinemaParams, cinemaPatch,
  roomInput, roomOutput, roomParams, roomPatch,
  seatBatch, seatInput, seatOutput, seatParams, seatPatch,
} from './schemas.js';
import { cinemaDatabaseError, createCinemaStore } from './store.js';

const cinemas = '/cinemas';
const cinema = `${cinemas}/:cinemaId`;
const rooms = `${cinema}/rooms`;
const room = `${rooms}/:roomId`;
const seats = `${room}/seats`;
const seat = `${seats}/:seatId`;
const seatList = z.object({ data: z.array(seatOutput) });

export const cinemaReads = [
  { method: 'get', path: cinemas, action: 'listCinemas', summary: 'List cinemas', paginated: true, output: cinemaOutput },
  { method: 'get', path: cinema, action: 'getCinema', summary: 'Get a cinema', params: cinemaParams, output: cinemaOutput },
  { method: 'get', path: rooms, action: 'listRooms', summary: 'List cinema rooms', params: cinemaParams, paginated: true, output: roomOutput },
  { method: 'get', path: room, action: 'getRoom', summary: 'Get a cinema room', params: roomParams, output: roomOutput },
  { method: 'get', path: seats, action: 'listSeats', summary: 'Get the fixed room layout', params: roomParams, paginated: true, output: seatOutput },
  { method: 'get', path: seat, action: 'getSeat', summary: 'Get a room seat', params: seatParams, output: seatOutput },
];

export const cinemaWrites = [
  { method: 'post', path: cinemas, action: 'createCinema', summary: 'Create a cinema', body: cinemaInput, output: cinemaOutput, status: 201 },
  { method: 'patch', path: cinema, action: 'updateCinema', summary: 'Update a cinema', params: cinemaParams, body: cinemaPatch, output: cinemaOutput },
  { method: 'delete', path: cinema, action: 'deleteCinema', summary: 'Delete a cinema', params: cinemaParams, status: 204 },
  { method: 'post', path: rooms, action: 'createRoom', summary: 'Create a cinema room', params: cinemaParams, body: roomInput, output: roomOutput, status: 201 },
  { method: 'patch', path: room, action: 'updateRoom', summary: 'Update a cinema room', params: roomParams, body: roomPatch, output: roomOutput, layout: true },
  { method: 'delete', path: room, action: 'deleteRoom', summary: 'Delete a cinema room', params: roomParams, status: 204 },
  { method: 'post', path: seats, action: 'createSeat', summary: 'Create a room seat', params: roomParams, body: seatInput, output: seatOutput, status: 201, layout: true },
  { method: 'patch', path: seat, action: 'updateSeat', summary: 'Update a room seat', params: seatParams, body: seatPatch, output: seatOutput, layout: true },
  { method: 'patch', path: seats, action: 'updateSeats', summary: 'Create or update seats in one transaction', params: roomParams, body: seatBatch, output: seatList, layout: true },
  { method: 'delete', path: seat, action: 'deleteSeat', summary: 'Delete a room seat', params: seatParams, status: 204 },
];

export function mountCinemaOperations(router, database, operations, guards = []) {
  const store = createCinemaStore(database);
  for (const { method, path, action, params, paginated, body, status = 200 } of operations) {
    const schemas = { ...(params && { params }), ...(body && { body }) };
    const middleware = [];
    if (params || body) middleware.push(validate(schemas));
    if (paginated) middleware.push(paginate);

    router[method](path, ...guards, ...middleware, async (req, res) => {
      const input = res.locals.validated ?? {};
      const output = await store[action](input.params, input.body, res.locals.pagination)
        .catch((error) => { throw cinemaDatabaseError(error); });
      if (status === 204) return res.status(status).end();
      return res.status(status).json(output);
    });
  }
}

export function createCinemaRouter(database, writeAccess) {
  const router = Router();
  mountCinemaOperations(router, database, cinemaReads);
  if (writeAccess !== undefined) {
    const { authenticate, authorize } = writeAccess;
    if (typeof authenticate !== 'function' || typeof authorize !== 'function') {
      throw new TypeError('Cinema writes require authenticate and authorize middleware');
    }
    mountCinemaOperations(router, database, cinemaWrites, [authenticate, authorize]);
  }
  return router;
}

export function registerCinemaOperations(operations, { protectedWrites = false } = {}) {
  return (registry, shared) => {
    for (const operation of operations) {
      const { method, path, summary, params, body, paginated, layout, status = 200 } = operation;
      const output = paginated ? z.object({
        data: z.array(operation.output),
        pagination: shared.pagination,
      }) : operation.output;
      const responses = {
        [status]: output ? jsonResponse('Success', output) : { description: 'Deleted' },
      };
      const request = {};
      if (params) {
        request.params = params;
        responses[404] = jsonResponse('Resource not found under the requested parent', shared.apiError);
      }
      if (paginated) request.query = paginationQuerySchema;
      if (body) {
        request.body = { required: true, content: { 'application/json': { schema: body } } };
      }
      if (params || paginated || body) {
        const error = body ? z.union([shared.validationError, shared.invalidJson]) : shared.validationError;
        responses[400] = jsonResponse('Invalid request', error);
      }
      if (method !== 'get') {
        responses[409] = jsonResponse('Name, position or reference conflict', shared.apiError);
        if (protectedWrites) {
          responses[401] = { description: 'Authentication required' };
          responses[403] = { description: 'Cinema management permission required' };
        }
      }
      if (layout) responses[422] = jsonResponse('Invalid seat bounds or span', shared.apiError);
      registry.registerPath({
        method, summary, request, responses, tags: ['Cinema setup'],
        path: `/api${path.replace(/:(\w+)/g, '{$1}')}`,
        ...(protectedWrites && method !== 'get' && { security: [{ bearerAuth: [] }] }),
      });
    }
  };
}
