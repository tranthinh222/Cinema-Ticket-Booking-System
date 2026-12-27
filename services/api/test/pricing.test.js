import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  PricingError,
  calculateBookingPricing,
  resolveDayType,
} from '../src/bookings/pricing.js';

describe('API booking pricing bridge (@cinema/shared/pricing)', () => {
  it('computes PostgreSQL-shaped booking totals in Node ESM', () => {
    const ticketPrices = [
      { id: 1, cinema_id: null, format: '2D', seat_type: 'standard', day_type: 'weekday', price: 65000 },
      { id: 2, cinema_id: 1, format: '2D', seat_type: 'standard', day_type: 'weekday', price: 60000 },
      { id: 3, cinema_id: null, format: '2D', seat_type: 'couple', day_type: 'weekday', price: 120000 },
      { id: 4, cinema_id: null, format: '2D', seat_type: 'standard', day_type: 'weekend', price: 80000 },
    ];
    const combos = [{ id: 1, name: 'Combo mẫu Sao Mai', price: 65000, is_active: true }];
    const holidays = [{ holiday_date: '2026-09-02' }];

    const weekdayTotal = calculateBookingPricing({
      showtime: { cinema_id: 1, format: '2D', starts_at: '2026-12-16T19:00:00+07:00' },
      seats: [
        { seat_id: 1, row_label: 'A', column_number: 1, seat_type: 'standard', span: 1 },
        { seat_id: 2, row_label: 'C', column_number: 1, seat_type: 'couple', span: 2 },
      ],
      comboSelections: [{ combo_id: 1, quantity: 1 }],
      ticketPrices,
      combos,
      holidays,
    });

    assert.equal(weekdayTotal.dayType, 'weekday');
    assert.equal(weekdayTotal.seatsAmount, 180000);
    assert.equal(weekdayTotal.combosAmount, 65000);
    assert.equal(weekdayTotal.totalAmount, 245000);

    assert.equal(resolveDayType('2026-12-19T10:00:00+07:00', holidays), 'weekend');
    assert.throws(
      () =>
        calculateBookingPricing({
          showtime: { cinema_id: 1, format: 'IMAX', starts_at: '2026-12-16T19:00:00+07:00' },
          seats: [{ seat_id: 1, seat_type: 'standard' }],
          ticketPrices,
          combos,
        }),
      (err) => err instanceof PricingError && err.code === 'TICKET_PRICE_NOT_FOUND',
    );
  });
});
