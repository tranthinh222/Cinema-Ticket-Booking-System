import { z } from 'zod';

const max = 2_147_483_647;
const id = z.number().int().min(1).max(max);
const pathId = z.string().regex(/^\d+$/).transform(Number).pipe(id)
  .meta({ type: 'integer', minimum: 1, maximum: max });
export const idParams = z.object({ id: pathId });
const money = z.number().int().min(0).max(max);
const format = z.enum(['2D', '3D', 'IMAX']);
const seat = z.enum(['standard', 'vip', 'couple']);
const day = z.enum(['weekday', 'weekend', 'holiday']);
const text = z.string().trim().refine(value => !value.includes('\0'));

export const priceInput = z.strictObject({
  cinema_id: id.nullable().optional(), format, seat_type: seat, day_type: day, price: money,
});
export const comboInput = z.strictObject({
  name: text.min(1), description: text.nullable().optional(), price: money,
  image_url: z.url({ protocol: /^https?$/ }).nullable().optional(),
  is_active: z.boolean().optional(),
});
const timestamps = { id, created_at: z.iso.datetime(), updated_at: z.iso.datetime() };

function patch(schema) {
  return schema.partial().refine(fields => Object.keys(fields).length > 0, 'Provide at least one field');
}

export const catalogs = [
  {
    table: 'ticket_prices', path: '/ticket-prices', tag: 'Ticket prices',
    input: priceInput, patch: patch(priceInput),
    output: priceInput.extend({ ...timestamps, cinema_id: id.nullable() }).meta({ id: 'TicketPrice' }),
    filters: z.object({
      cinema_id: z.union([z.literal('global'), pathId]).optional(),
      format: format.optional(), seat_type: seat.optional(), day_type: day.optional(),
    }),
  },
  {
    table: 'combos', path: '/combos', tag: 'Combos',
    input: comboInput, patch: patch(comboInput),
    output: comboInput.extend({
      ...timestamps, name: z.string(), description: z.string().nullable(),
      image_url: z.string().nullable(), is_active: z.boolean(),
    }).meta({ id: 'Combo' }),
    filters: z.object({ is_active: z.enum(['true', 'false']).optional() }),
  },
];
