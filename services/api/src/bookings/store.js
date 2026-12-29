import { randomBytes } from 'node:crypto';
import { HttpError } from '../errors/httpError.js';
import { createDefaultHoldAdapter } from './holdAdapter.js';
import { createPaymentClient } from './paymentClient.js';
import { calculateBookingPricing, PricingError } from './pricing.js';
import { MAX_COMBO_QUANTITY } from './schemas.js';

const BOOKING_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const BOOKING_CODE_LENGTH = 8;
const MAX_CODE_INSERT_ATTEMPTS = 5;

export function generateBookingCode(length = BOOKING_CODE_LENGTH) {
  const bytes = randomBytes(length);
  let code = '';
  for (let i = 0; i < length; i += 1) {
    code += BOOKING_CODE_ALPHABET[bytes[i] % BOOKING_CODE_ALPHABET.length];
  }
  return code;
}

function normalizeCombos(combos = []) {
  const merged = new Map();
  for (const item of combos) {
    const comboId = item.combo_id ?? item.comboId;
    const quantity = Number(item.quantity);
    if (!Number.isSafeInteger(comboId) || comboId <= 0 || !Number.isSafeInteger(quantity) || quantity <= 0) {
      throw new HttpError(400, 'Invalid combo selection', { code: 'VALIDATION_ERROR' });
    }
    const nextQty = (merged.get(comboId) ?? 0) + quantity;
    if (nextQty > MAX_COMBO_QUANTITY) {
      throw new HttpError(400, `Combo quantity cannot exceed ${MAX_COMBO_QUANTITY}`, {
        code: 'VALIDATION_ERROR',
      });
    }
    merged.set(comboId, nextQty);
  }
  return Array.from(merged.entries(), ([comboId, quantity]) => ({ comboId, quantity }));
}

function buildReturnUrl(returnUrl, bookingCode, getClientOrigin) {
  if (returnUrl) {
    const url = new URL(returnUrl);
    if (!url.searchParams.has('code')) {
      url.searchParams.set('code', bookingCode);
    }
    return url.toString();
  }
  const baseOrigin = String(getClientOrigin() || 'http://localhost:5173').replace(/\/+$/, '');
  return `${baseOrigin}/booking/result?code=${encodeURIComponent(bookingCode)}`;
}

function isBookingCodeCollision(error) {
  return error?.code === '23505' && String(error?.constraint || error?.detail || '').includes('code');
}

async function insertBookingWithUniqueCode(trx, rowData) {
  for (let attempt = 1; attempt <= MAX_CODE_INSERT_ATTEMPTS; attempt += 1) {
    const code = generateBookingCode();
    try {
      const [inserted] = await trx('bookings')
        .insert({ ...rowData, code })
        .returning('*');
      return inserted;
    } catch (error) {
      if (attempt < MAX_CODE_INSERT_ATTEMPTS && isBookingCodeCollision(error)) {
        continue;
      }
      throw error;
    }
  }
  throw new Error('Failed to generate unique booking code');
}

/**
 * Orchestrates booking creation from a verified seat hold:
 * locks hold via holdAdapter, computes authoritative server pricing,
 * persists pending booking idempotently by hold_id, and initiates payment.
 */
export function createBookingStore(
  database,
  {
    holdAdapter = createDefaultHoldAdapter(),
    paymentClient = createPaymentClient(),
    loadHolidays = async () => [],
    getClientOrigin = () => (process.env.CLIENT_ORIGIN || 'http://localhost:5173').replace(/\/+$/, ''),
  } = {},
) {
  return {
    async createBooking({
      holdId,
      holdToken,
      userId = null,
      combos = [],
      customer,
      returnUrl,
      requestId,
    }) {
      const normalizedCombos = normalizeCombos(combos);

      const persisted = await database.transaction(async (trx) => {
        const verifiedHold = await holdAdapter.verifyAndLockHold(trx, {
          holdId,
          holdToken,
          userId,
        });

        const existing = await trx('bookings').where({ hold_id: verifiedHold.holdId }).first();
        if (existing) {
          if (existing.status !== 'pending') {
            throw new HttpError(409, 'Booking for this hold is already finalized', {
              code: 'BOOKING_ALREADY_FINALIZED',
            });
          }
          const [existingSeats, existingCombos] = await Promise.all([
            trx('booking_seats').where({ booking_id: existing.id }).orderBy('seat_id'),
            trx('booking_combos').where({ booking_id: existing.id }).orderBy('combo_id'),
          ]);
          return {
            created: false,
            booking: existing,
            seats: existingSeats,
            combos: existingCombos,
            expiresAt: verifiedHold.expiresAt ?? null,
          };
        }

        const showtime = await trx('showtimes')
          .where({ id: verifiedHold.showtimeId })
          .first('id', 'cinema_id', 'format', 'starts_at', 'status');
        if (!showtime) {
          throw new HttpError(404, 'Showtime not found', { code: 'SHOWTIME_NOT_FOUND' });
        }
        if (showtime.status !== 'on_sale') {
          throw new HttpError(409, 'Showtime is not on sale', { code: 'SHOWTIME_NOT_ON_SALE' });
        }

        const ticketPrices = await trx('ticket_prices')
          .where({ format: showtime.format })
          .andWhere((qb) => qb.where('cinema_id', showtime.cinema_id).orWhereNull('cinema_id'))
          .select('id', 'cinema_id', 'format', 'seat_type', 'day_type', 'price');

        const comboIds = normalizedCombos.map((item) => item.comboId);
        let comboRows = [];
        if (comboIds.length > 0) {
          comboRows = await trx('combos')
            .whereIn('id', comboIds)
            .andWhere({ is_active: true })
            .select('id', 'name', 'price', 'is_active');
          if (comboRows.length !== comboIds.length) {
            throw new HttpError(400, 'One or more selected combos are unavailable', {
              code: 'COMBO_UNAVAILABLE',
            });
          }
        }

        const holidays = await loadHolidays(trx, showtime);

        let pricing;
        try {
          pricing = calculateBookingPricing({
            showtime: {
              cinemaId: showtime.cinema_id,
              format: showtime.format,
              startsAt: showtime.starts_at,
            },
            seats: verifiedHold.seats,
            comboSelections: normalizedCombos,
            ticketPrices,
            combos: comboRows,
            holidays,
          });
        } catch (error) {
          if (error instanceof PricingError) {
            if (error.code === 'TICKET_PRICE_NOT_FOUND') {
              throw new HttpError(422, 'Ticket pricing is not configured for this showtime', {
                code: 'PRICING_NOT_CONFIGURED',
              });
            }
            throw new HttpError(400, error.message, { code: 'PRICING_ERROR' });
          }
          throw error;
        }

        const booking = await insertBookingWithUniqueCode(trx, {
          user_id: userId ?? verifiedHold.userId ?? null,
          showtime_id: showtime.id,
          hold_id: verifiedHold.holdId,
          customer_name: customer.full_name,
          customer_email: customer.email,
          customer_phone: customer.phone,
          status: 'pending',
          seats_amount: pricing.seatsAmount,
          combos_amount: pricing.combosAmount,
          total_amount: pricing.totalAmount,
        });

        const seatRows = pricing.seats.map((seat) => ({
          booking_id: booking.id,
          showtime_id: showtime.id,
          seat_id: seat.seatId,
          seat_type: seat.seatType,
          price: seat.unitPrice,
        }));
        const insertedSeats = await trx('booking_seats').insert(seatRows).returning('*');

        let insertedCombos = [];
        if (pricing.combos.length > 0) {
          const comboInsertRows = pricing.combos.map((combo) => ({
            booking_id: booking.id,
            combo_id: combo.comboId,
            quantity: combo.quantity,
            unit_price: combo.unitPrice,
          }));
          insertedCombos = await trx('booking_combos').insert(comboInsertRows).returning('*');
        }

        return {
          created: true,
          booking,
          seats: insertedSeats,
          combos: insertedCombos,
          expiresAt: verifiedHold.expiresAt ?? null,
        };
      });

      const resolvedReturnUrl = buildReturnUrl(returnUrl, persisted.booking.code, getClientOrigin);
      const parsedExpiry = persisted.expiresAt ? new Date(persisted.expiresAt) : null;
      const expiresAtIso =
        parsedExpiry && !Number.isNaN(parsedExpiry.getTime()) ? parsedExpiry.toISOString() : undefined;
      const payment = await paymentClient.createPayment({
        bookingId: persisted.booking.id,
        bookingCode: persisted.booking.code,
        amount: persisted.booking.total_amount,
        idempotencyKey: `booking-${persisted.booking.id}`,
        returnUrl: resolvedReturnUrl,
        ...(expiresAtIso ? { expiresAt: expiresAtIso } : {}),
        requestId,
      });

      const [updatedBooking] = await database('bookings')
        .where({ id: persisted.booking.id })
        .update({
          payment_transaction_id: payment.transaction.id,
          payment_amount: payment.transaction.amount,
          updated_at: database.fn.now(),
        })
        .returning('*');

      return {
        created: persisted.created,
        booking: updatedBooking ?? {
          ...persisted.booking,
          payment_transaction_id: payment.transaction.id,
          payment_amount: payment.transaction.amount,
        },
        seats: persisted.seats,
        combos: persisted.combos,
        payment: {
          transaction_id: payment.transaction.id,
          status: payment.transaction.status,
          amount: payment.transaction.amount,
          checkout_url: payment.checkoutUrl,
        },
      };
    },
  };
}
